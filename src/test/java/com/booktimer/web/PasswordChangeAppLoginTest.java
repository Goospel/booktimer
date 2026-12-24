package com.booktimer.web;

import com.booktimer.auth.ApiTokenService;
import com.booktimer.user.Role;
import com.booktimer.user.TossLinkCode;
import com.booktimer.user.TossLinkCodeRepository;
import com.booktimer.user.User;
import com.booktimer.user.UserRegistrationService;
import com.booktimer.user.UserRepository;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestBuilders.formLogin;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.flash;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 웹 설정에서 비밀번호를 바꾼 뒤의 앱 로그인(API 토큰 · 연결 코드 · Apple 연결) — 실제 빈 + H2.
 *
 * <p>웹 요청은 {@code user(...)} 후처리기 대신 <b>폼 로그인이 준 세션 쿠키</b>로 보낸다 — 후처리기는 저장된 세션과
 * 무관하게 인증을 채워 「지금 쓰는 세션이 남는다」를 물을 수 없다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class PasswordChangeAppLoginTest {

    private static final String OLD_PASSWORD = "oldpw1234";
    private static final String CHANGED = "비밀번호를 변경했습니다. 다른 기기와 앱의 로그인은 해제돼요 — 앱에서는 다시 로그인해 주세요.";
    private static final String APPLE_KEPT = " 연결된 Apple 로그인은 그대로예요 — 본인이 연결하지 않았다면 아래 「아이폰 앱 연결」에서 해제하세요.";

    @Autowired MockMvc mockMvc;
    @Autowired UserRepository userRepository;
    @Autowired UserRegistrationService registrationService;
    @Autowired TossLinkCodeRepository linkCodeRepository;
    @Autowired ApiTokenService apiTokenService;

    /** @param appleSub 붙일 Apple 신원, 없으면 null */
    private User local(String loginId, String appleSub) {
        User u = registrationService.register(loginId + "@booktimer.com", OLD_PASSWORD, loginId, "독서가", "Asia/Seoul",
                Role.USER, LocalDate.of(2026, 12, 24));
        if (appleSub != null) {
            u.linkAppleSub(appleSub);
        }
        return userRepository.saveAndFlush(u);
    }

    private void unusedCode(User u, String hashChar) {
        linkCodeRepository.saveAndFlush(TossLinkCode.issue(u, hashChar.repeat(64), Instant.now().plusSeconds(300),
                TossLinkCode.Purpose.LINK_TOSS));
    }

    private Cookie[] webLogin(String loginId) throws Exception {
        Cookie[] cookies = mockMvc.perform(formLogin("/login").user(loginId).password(OLD_PASSWORD))
                .andReturn().getResponse().getCookies();
        assertThat(cookies).extracting(Cookie::getName).contains("SESSION");
        return cookies;
    }

    private ResultActions changePassword(Cookie[] session, String currentPassword) throws Exception {
        return mockMvc.perform(post("/settings/password").cookie(session).with(csrf())
                        .param("currentPassword", currentPassword)
                        .param("newPassword", "newpw5678")
                        .param("confirmPassword", "newpw5678"))
                .andExpect(redirectedUrl("/settings"));
    }

    private ResultActions dashboard(String token) throws Exception {
        return mockMvc.perform(get("/api/dashboard").header("Authorization", "Bearer " + token));
    }

    @Test
    @DisplayName("REQ-01 · 비밀번호를 바꾸면 그 계정의 앱 로그인이 끝난다")
    void changeEndsAppLogin() throws Exception {
        User me = local("pwapp1", "sub.pwapp.1");
        String myToken = apiTokenService.issue(me);
        String othersToken = apiTokenService.issue(local("pwapp2", null));
        unusedCode(me, "a");
        Cookie[] session = webLogin("pwapp1");
        dashboard(myToken).andExpect(status().isOk()); // 양성 대조

        changePassword(session, OLD_PASSWORD).andExpect(flash().attributeExists("message"));

        dashboard(myToken).andExpect(status().isUnauthorized());
        dashboard(othersToken).andExpect(status().isOk());
        assertThat(linkCodeRepository.findByUserAndUsedAtIsNull(me)).as("미사용 연결 코드").isEmpty();
        assertThat(userRepository.findById(me.getId()).orElseThrow().getAppleSub()).isEqualTo("sub.pwapp.1");
        mockMvc.perform(get("/settings").cookie(session)).andExpect(status().isOk()); // 지금 쓰는 웹 세션은 남는다
    }

    @Test
    @DisplayName("REQ-01 · 현재 비밀번호가 틀리면 앱 로그인이 그대로다")
    void wrongCurrentPasswordKeepsAppLogin() throws Exception {
        User me = local("pwapp3", "sub.pwapp.3");
        String myToken = apiTokenService.issue(me);
        unusedCode(me, "b");

        changePassword(webLogin("pwapp3"), "WRONGpw12")
                .andExpect(flash().attribute("error", "현재 비밀번호가 올바르지 않습니다."));

        dashboard(myToken).andExpect(status().isOk());
        assertThat(linkCodeRepository.findByUserAndUsedAtIsNull(me)).hasSize(1);
        assertThat(userRepository.findById(me.getId()).orElseThrow().getAppleSub()).isEqualTo("sub.pwapp.3");
    }

    @Test
    @DisplayName("REQ-03 · 완료 문구가 앱 재로그인을 알린다")
    void messageTellsAppReloginAndAppleLink() throws Exception {
        local("pwapp4", null);
        local("pwapp5", "sub.pwapp.5");

        changePassword(webLogin("pwapp4"), OLD_PASSWORD).andExpect(flash().attribute("message", CHANGED));
        changePassword(webLogin("pwapp5"), OLD_PASSWORD).andExpect(flash().attribute("message", CHANGED + APPLE_KEPT));
    }
}
