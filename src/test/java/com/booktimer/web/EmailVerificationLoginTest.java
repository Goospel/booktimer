package com.booktimer.web;

import com.booktimer.email.EmailTokenRepository;
import com.booktimer.email.EmailTokenService;
import com.booktimer.email.EmailTokenType;
import com.booktimer.user.Role;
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
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.view;

/** 이메일 인증은 그 계정에 로그인한 사람이 마친다 — 폼 로그인이 준 실제 세션 쿠키 + H2. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class EmailVerificationLoginTest {

    private static final String PASSWORD = "oldpw1234";

    @Autowired MockMvc mockMvc;
    @Autowired UserRepository userRepository;
    @Autowired UserRegistrationService registrationService;
    @Autowired EmailTokenService tokenService;
    @Autowired EmailTokenRepository tokenRepository;

    private User unverified(String loginId) {
        return registrationService.register(loginId + "@booktimer.com", PASSWORD, loginId, "독서가", "Asia/Seoul",
                Role.USER, LocalDate.of(2026, 12, 24));
    }

    private MvcResult login(String loginId, Cookie... session) throws Exception {
        var request = post("/login").with(csrf()).param("username", loginId).param("password", PASSWORD);
        if (session.length > 0) {
            request.cookie(session);
        }
        return mockMvc.perform(request).andExpect(status().is3xxRedirection()).andReturn();
    }

    private Cookie[] sessionOf(String loginId) throws Exception {
        return login(loginId).getResponse().getCookies();
    }

    private ResultActions confirm(Cookie[] session, String token) throws Exception {
        return mockMvc.perform(post("/verify-email").cookie(session).with(csrf()).param("token", token))
                .andExpect(view().name("verify-email-result"));
    }

    private boolean verified(User user) {
        return userRepository.findById(user.getId()).orElseThrow().isEmailVerified();
    }

    private int unusedLinks(User user) {
        return tokenRepository.findByUserAndTypeAndUsedAtIsNull(user, EmailTokenType.VERIFICATION).size();
    }

    @Test
    @DisplayName("REQ-08 · 로그인 없이 연 인증 링크는 로그인을 거쳐 돌아온다")
    void linkWithoutLoginComesBackAfterLogin() throws Exception {
        String token = tokenService.issue(unverified("evlogin1"), EmailTokenType.VERIFICATION);

        MvcResult opened = mockMvc.perform(get("/verify-email?token=" + token)) // 주소에 실어야 되돌아올 주소에 남는다
                .andExpect(redirectedUrl("/login")).andReturn();
        String next = login("evlogin1", opened.getResponse().getCookies()).getResponse().getRedirectedUrl();

        assertThat(next).startsWith("http://localhost/verify-email?token=" + token);
    }

    @Test
    @DisplayName("REQ-09 · 다른 계정으로는 인증되지 않고 링크는 남는다")
    void anotherAccountCannotVerifyAndLinkSurvives() throws Exception {
        User owner = unverified("evowner");
        User another = unverified("evother");
        String token = tokenService.issue(owner, EmailTokenType.VERIFICATION);
        String sibling = tokenService.issue(owner, EmailTokenType.VERIFICATION);

        confirm(sessionOf("evother"), token)
                .andExpect(content().string(containsString("다른 계정으로 로그인돼 있어요")))
                .andExpect(content().string(containsString("링크는 아직 쓸 수 있어요")))
                .andExpect(content().string(containsString("action=\"/logout\"")));
        assertThat(verified(owner)).isFalse();
        assertThat(verified(another)).isFalse();
        assertThat(unusedLinks(owner)).as("그 링크와 형제 링크").isEqualTo(2);

        confirm(sessionOf("evowner"), token) // 양성 대조
                .andExpect(content().string(containsString("이메일 인증 완료")));
        assertThat(verified(owner)).isTrue();
        assertThat(unusedLinks(owner)).as("성공하면 형제 링크도 끝").isZero();
        confirm(sessionOf("evowner"), sibling).andExpect(content().string(containsString("인증 링크가 만료됐어요")));
    }

    @Test
    @DisplayName("REQ-10 · 확인 화면을 여러 번 열어도 링크는 한 번만 쓰인다")
    void openingTheScreenDoesNotUseTheLink() throws Exception {
        User owner = unverified("evtwice");
        String token = tokenService.issue(owner, EmailTokenType.VERIFICATION);
        Cookie[] session = sessionOf("evtwice");

        for (int i = 0; i < 2; i++) {
            mockMvc.perform(get("/verify-email").cookie(session).param("token", token))
                    .andExpect(status().isOk())
                    .andExpect(view().name("verify-email-confirm"));
        }
        assertThat(verified(owner)).isFalse();

        confirm(session, token).andExpect(content().string(containsString("이메일 인증 완료")));
        confirm(session, token)
                .andExpect(content().string(containsString("인증 링크가 만료됐어요")))
                .andExpect(content().string(containsString("설정에서 인증 메일을 다시 받을 수 있어요")))
                .andExpect(content().string(containsString("href=\"/settings\"")));
        assertThat(verified(owner)).isTrue();
    }
}
