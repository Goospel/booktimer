package com.booktimer.security;

import com.booktimer.user.Role;
import com.booktimer.user.User;
import com.booktimer.user.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import java.net.URI;
import java.util.List;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.response.SecurityMockMvcResultMatchers.authenticated;
import static org.springframework.security.test.web.servlet.response.SecurityMockMvcResultMatchers.unauthenticated;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;

/**
 * 로그인 무차별 대입 방어 통합 테스트 (MockMvc, 실제 Security 필터 체인).
 *
 * <p>같은 IP에서 비밀번호를 {@link LoginAttemptService#MAX_ATTEMPTS}회 틀리면, 그 뒤로는
 * <b>올바른 비밀번호로도</b> 로그인이 차단(미인증)되어야 한다. 다른 IP는 영향을 받지 않는다.
 * 실패/성공 집계는 인증 이벤트로, 차단은 {@code LoginAttemptFilter}가 담당한다.
 */
@SpringBootTest
@Transactional
class LoginBruteForceTest {

    private static final String EMAIL = "victim@booktimer.com";
    private static final String LOGIN_ID = "victim1"; // 로그인 식별자(이메일 아님)
    private static final String PASSWORD = "rawpw1234";
    private static final String ATTACKER_IP = "203.0.113.7";

    @Autowired
    private WebApplicationContext context;
    @Autowired
    private UserRepository userRepository;
    @Autowired
    private PasswordEncoder passwordEncoder;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        saveUser(EMAIL, LOGIN_ID);
    }

    private void saveUser(String email, String loginId) {
        User u = User.of(email, passwordEncoder.encode(PASSWORD), "책벌레", "Asia/Seoul", Role.USER);
        u.assignLoginId(loginId);
        userRepository.save(u);
    }

    private static RequestPostProcessor fromIp(String ip) {
        return request -> {
            request.setRemoteAddr(ip);
            return request;
        };
    }

    private void attemptLogin(String ip, String password) throws Exception {
        login(ip, LOGIN_ID, password);
    }

    private ResultActions login(String ip, String loginId, String password) throws Exception {
        return mvc.perform(post("/login")
                .param("username", loginId)
                .param("password", password)
                .with(csrf())
                .with(fromIp(ip)));
    }

    @Test
    @DisplayName("같은 IP에서 MAX회 실패하면, 올바른 비밀번호로도 차단된다")
    void afterMaxFailures_correctPasswordBlocked() throws Exception {
        for (int i = 0; i < LoginAttemptService.MAX_ATTEMPTS; i++) {
            attemptLogin(ATTACKER_IP, "WRONG");
        }

        // 이제 올바른 비밀번호여도 차단 — 미인증 + 로그인 에러로 리다이렉트.
        mvc.perform(post("/login")
                        .param("username", LOGIN_ID)
                        .param("password", PASSWORD)
                        .with(csrf())
                        .with(fromIp(ATTACKER_IP)))
                .andExpect(unauthenticated())
                .andExpect(redirectedUrl("/login?error"));
    }

    @Test
    @DisplayName("한 IP가 잠겨도 다른 IP는 올바른 비밀번호로 정상 로그인된다")
    void otherIp_unaffected() throws Exception {
        for (int i = 0; i < LoginAttemptService.MAX_ATTEMPTS; i++) {
            attemptLogin(ATTACKER_IP, "WRONG");
        }

        mvc.perform(post("/login")
                        .param("username", LOGIN_ID)
                        .param("password", PASSWORD)
                        .with(csrf())
                        .with(fromIp("198.51.100.20")))
                .andExpect(authenticated().withUsername(LOGIN_ID));
    }

    @Test
    @DisplayName("로그인 시도 제한은 로그인으로 처리되는 모든 요청에 똑같이 적용된다")
    void lockout_coversEveryLoginRequest() throws Exception {
        URI loginUri = URI.create("/%6Cogin");
        // 양성 대조군 — 잠기지 않은 IP에서는 이 요청이 실제로 로그인된다.
        mvc.perform(post(loginUri)
                        .param("username", LOGIN_ID)
                        .param("password", PASSWORD)
                        .with(csrf())
                        .with(fromIp("203.0.113.60")))
                .andExpect(authenticated().withUsername(LOGIN_ID));

        for (int i = 0; i < LoginAttemptService.MAX_ATTEMPTS; i++) {
            attemptLogin("203.0.113.61", "WRONG");
        }
        mvc.perform(post(loginUri)
                        .param("username", LOGIN_ID)
                        .param("password", PASSWORD)
                        .with(csrf())
                        .with(fromIp("203.0.113.61")))
                .andExpect(unauthenticated())
                .andExpect(redirectedUrl("/login?error"));
    }

    @Test
    @DisplayName("여러 계정이 섞여도 시도 제한 합계가 맞다")
    void mixedAccounts_countTogether() throws Exception {
        String ip = "203.0.113.62";
        saveUser("other@booktimer.com", "other1");
        for (int i = 0; i < LoginAttemptService.MAX_ATTEMPTS - 1; i++) {
            attemptLogin(ip, "WRONG");
        }
        login(ip, "other1", PASSWORD).andExpect(authenticated().withUsername("other1"));
        attemptLogin(ip, "WRONG");

        login(ip, LOGIN_ID, PASSWORD)
                .andExpect(unauthenticated())
                .andExpect(redirectedUrl("/login?error"));
    }

    @Test
    @DisplayName("같은 IP를 쓰는 여러 사용자가 저마다 몇 번 틀린 뒤 로그인해도 아무도 잠기지 않는다")
    void sharedIp_usersWhoEventuallySucceed_areNotBlocked() throws Exception {
        String ip = "203.0.113.63";
        for (String loginId : List.of("family1", "family2", "family3")) {
            saveUser(loginId + "@booktimer.com", loginId);
            for (int i = 0; i < LoginAttemptService.MAX_ATTEMPTS - 1; i++) {
                login(ip, loginId, "WRONG").andExpect(unauthenticated());
            }
            login(ip, loginId, PASSWORD).andExpect(authenticated().withUsername(loginId));
        }
    }

    @Test
    @DisplayName("보안: 비밀번호 없는 소셜 계정의 login_id로 폼 로그인해도 없는 계정과 똑같이 /login?error다 — UsernameNotFoundException 전환이 응답 채널까지 바꾸지 않는지 지키는 회귀 가드(hideUserNotFoundExceptions가 꺼지면 여기서 깨진다). ⚠️ 음성 판정 전용: 이 전환의 본체인 '시간 균일화'는 MockMvc로 관측되지 않으므로 그 계측기는 BookTimerUserDetailsServiceTest 쪽이다")
    void socialAccount_formLogin_sameAsUnknownAccount() throws Exception {
        User social = User.ofOAuth("social-login@booktimer.com", "소셜", "Asia/Seoul", Role.USER,
                com.booktimer.user.AuthProvider.GOOGLE);
        social.assignLoginId("socialform");
        userRepository.save(social);

        mvc.perform(post("/login")
                        .param("username", "socialform")
                        .param("password", "아무비밀번호")
                        .with(csrf())
                        .with(fromIp("198.51.100.30")))
                .andExpect(unauthenticated())
                .andExpect(redirectedUrl("/login?error"));

        // 양성 대조군 — 아예 없는 login_id도 같은 응답이다(둘을 응답으로 구분할 수 없다).
        mvc.perform(post("/login")
                        .param("username", "ghostaccount")
                        .param("password", "아무비밀번호")
                        .with(csrf())
                        .with(fromIp("198.51.100.31")))
                .andExpect(unauthenticated())
                .andExpect(redirectedUrl("/login?error"));
    }
}
