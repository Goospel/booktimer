package com.booktimer.security;

import com.booktimer.auth.ApiTokenService;
import com.booktimer.testsupport.FakeGoogle;
import com.booktimer.testsupport.MessengerTest;
import com.booktimer.user.AccountService;
import com.booktimer.user.Role;
import com.booktimer.user.User;
import com.booktimer.user.UserRegistrationService;
import com.booktimer.user.UserRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.authentication.event.AuthenticationSuccessEvent;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.web.http.SessionRepositoryFilter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.time.LocalDate;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 세션은 로그인할 때의 계정에만 통한다 — 실제 로그인 필터 + 세션 테이블(H2).
 *
 * <p>{@code @Transactional}을 달지 않는다 — 세션 저장소는 제 트랜잭션으로 커밋한다. 만든 계정은 {@link #cleanUp}이 지운다.
 */
@MessengerTest
class SessionAccountTest {

    /** 소스 상수를 안 쓰고 리터럴로 둔다 — 이름이 바뀌면 배포 순간 모든 세션이 「번호 없는 세션」이 된다. */
    private static final String ACCOUNT_ID = "loginAccountId";
    private static final String PASSWORD = "oldpw1234";
    private static final String LOGIN_ID = "sessacct";
    private static final String FIRST = "sess.first@gmail.com";
    private static final String SECOND = "sess.second@gmail.com";

    @Autowired MockMvc mockMvc;
    @Autowired UserRepository userRepository;
    @Autowired UserRegistrationService registrationService;
    @Autowired AccountService accountService;
    @Autowired ApiTokenService apiTokenService;
    @Autowired CurrentUserService currentUserService;
    @Autowired SessionRepository<? extends Session> sessions;
    @Autowired SessionRepositoryFilter<? extends Session> sessionFilter;
    @Autowired JdbcTemplate jdbc;

    @AfterEach
    void cleanUp() {
        RequestContextHolder.resetRequestAttributes();
        userRepository.findByEmail(FIRST).ifPresent(accountService::purgeUnverifiedLocalAccount);
        userRepository.findByEmail(SECOND).ifPresent(accountService::purgeUnverifiedLocalAccount);
    }

    // ── REQ-11 ──────────────────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-11 · 아이디로 로그인한 세션에 계정 번호가 적힌다")
    void formLoginRecordsAccountId() throws Exception {
        User user = join(FIRST, "가람");

        assertThat(accountIdIn(login())).isEqualTo(user.getId());
    }

    @Test
    @DisplayName("REQ-11 · 구글로 로그인한 세션에 계정 번호가 적힌다 — 온보딩 전 세션도 그대로 통한다(REQ-13)")
    void googleLoginRecordsAccountId() throws Exception {
        Cookie session = new FakeGoogle(mockMvc).login("sess-sub-1", FIRST).andReturn().getResponse().getCookie("SESSION");

        User user = userRepository.findByEmail(FIRST).orElseThrow();
        assertThat(user.getLoginId()).as("온보딩 전").isNull();
        assertThat(accountIdIn(session)).isEqualTo(user.getId());
        mockMvc.perform(get("/onboarding").cookie(session)).andExpect(status().isOk());
    }

    @Test
    @DisplayName("REQ-11 · 계정 번호를 못 찾아도 로그인은 깨지지 않고 0이 적힌다")
    void accountLookupFailureDoesNotBreakLogin() {
        for (RuntimeException failure : List.of(new AuthenticatedUserNotFoundException(LOGIN_ID), new RuntimeException("db"))) {
            CurrentUserService lookup = mock(CurrentUserService.class);
            when(lookup.resolve(anyString())).thenThrow(failure);
            MockHttpServletRequest request = new MockHttpServletRequest();
            request.getSession(true);
            RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));

            new SessionLifetimeListener(lookup).onAuthenticationSuccess(new AuthenticationSuccessEvent(
                    UsernamePasswordAuthenticationToken.authenticated(LOGIN_ID, null, List.of())));

            assertThat(request.getSession(false).getAttribute(ACCOUNT_ID)).isEqualTo(0L);
        }
    }

    // ── REQ-12 ──────────────────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-12 · 세션은 로그인할 때의 계정에만 통한다 — 화면은 로그인으로, 끊긴 뒤에도 로그인 안 된 상태다")
    void sessionWorksOnlyForItsAccount() throws Exception {
        Cookie former = sessionOfFormerAccount();
        join(SECOND, "나루");

        settings(login()).andExpect(status().isOk()).andExpect(content().string(containsString("나루"))); // 양성 대조
        settings(former).andExpect(redirectedUrl("/login")).andExpect(content().string(not(containsString("나루"))));
        assertThat(sessions.findById(idOf(former))).isNull();
        settings(former).andExpect(redirectedUrl("/login"));
    }

    @Test
    @DisplayName("REQ-12 · API는 로그인 화면 대신 401")
    void apiAnswers401() throws Exception {
        Cookie former = sessionOfFormerAccount();
        join(SECOND, "나루");

        mockMvc.perform(get("/api/dashboard").cookie(login())).andExpect(status().isOk()); // 양성 대조
        mockMvc.perform(get("/api/dashboard").cookie(former))
                .andExpect(status().isUnauthorized()).andExpect(content().string(""));
    }

    @Test
    @DisplayName("REQ-12 · Authorization 머리말이 붙은 화면 요청도 같다")
    void headerDoesNotChangeTheCheck() throws Exception {
        Cookie former = sessionOfFormerAccount();
        join(SECOND, "나루");

        mockMvc.perform(get("/settings").cookie(former).header(HttpHeaders.AUTHORIZATION, "Bearer x"))
                .andExpect(redirectedUrl("/login")).andExpect(content().string(not(containsString("나루"))));
        assertThat(sessions.findById(idOf(former))).isNull();
    }

    @Test
    @DisplayName("REQ-12 · 계정이 없어진 세션은 500이 아니라 로그인으로 간다")
    void sessionWithoutAccountGoesToLogin() throws Exception {
        settings(sessionOfFormerAccount()).andExpect(redirectedUrl("/login"));
    }

    @Test
    @DisplayName("REQ-12 · 겹친 두 요청이 같은 세션을 끊어도 오류가 없다")
    void overlappedRequestsCanBothEndTheSession() throws Exception {
        Cookie former = sessionOfFormerAccount();
        join(SECOND, "나루");
        FilterChain ended = (request, response) -> assertThatThrownBy(() -> resolveIn((HttpServletRequest) request))
                .isInstanceOf(SessionAccountMismatchException.class);

        overlapped(former, ended);

        assertThat(sessions.findById(idOf(former))).isNull();
    }

    // ── REQ-13 ──────────────────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-13 · 토큰으로 인증한 요청은 함께 온 세션 쿠키와 견주지 않는다")
    void tokenRequestIgnoresTheSession() throws Exception {
        join(FIRST, "가람");
        Cookie session = login();
        User other = registrationService.register(SECOND, PASSWORD, "sessother", "나루", "Asia/Seoul", Role.USER,
                LocalDate.of(2026, 12, 24));

        Cookie renewed = mockMvc.perform(get("/api/dashboard").cookie(session)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + apiTokenService.issue(other)))
                .andExpect(status().isOk()).andReturn().getResponse().getCookie("SESSION"); // 스프링이 세션 ID를 바꾼다
        settings(renewed).andExpect(status().isOk());
    }

    @Test
    @DisplayName("REQ-13 · 번호 없는 세션은 그대로 통하고 첫 요청 뒤 번호가 적힌다")
    void sessionWithoutNumberGetsOne() throws Exception {
        User user = join(FIRST, "가람");
        Cookie session = login();
        forgetAccountId(session);

        settings(session).andExpect(status().isOk());

        assertThat(accountIdIn(session)).isEqualTo(user.getId());
    }

    @Test
    @DisplayName("REQ-13 · 번호 없는 세션으로 겹친 두 요청이 함께 번호를 적어도 오류가 없다")
    void overlappedRequestsCanBothRecordTheNumber() throws Exception {
        User user = join(FIRST, "가람");
        Cookie session = login();
        forgetAccountId(session);

        overlapped(session, (request, response) -> resolveIn((HttpServletRequest) request));

        assertThat(accountIdIn(session)).isEqualTo(user.getId());
    }

    @Test
    @DisplayName("REQ-13 · 아이디를 바꾼 세션은 그대로 통한다")
    void sessionSurvivesLoginIdChange() throws Exception {
        User user = join(FIRST, "가람");
        Cookie session = login();
        accountService.changeLoginId(user, "sessrenamed");

        settings(session).andExpect(status().isOk());
    }

    // ── 도우미 ──────────────────────────────────────────────────────────────

    private User join(String email, String nickname) {
        return registrationService.register(email, PASSWORD, LOGIN_ID, nickname, "Asia/Seoul", Role.USER,
                LocalDate.of(2026, 12, 24));
    }

    /** {@link #LOGIN_ID}로 폼 로그인한 세션 쿠키. */
    private Cookie login() throws Exception {
        Cookie anonymous = mockMvc.perform(get("/login")).andReturn().getResponse().getCookie("SESSION");
        return mockMvc.perform(post("/login").cookie(anonymous).with(csrf())
                        .param("username", LOGIN_ID).param("password", PASSWORD))
                .andExpect(redirectedUrl("/")).andReturn().getResponse().getCookie("SESSION");
    }

    /** 지금은 없는 계정으로 로그인했던 세션. */
    private Cookie sessionOfFormerAccount() throws Exception {
        User former = join(FIRST, "가람");
        Cookie cookie = login();
        String where = " WHERE SESSION_ID = ?";
        Map<String, Object> row = jdbc.queryForMap("SELECT * FROM SPRING_SESSION" + where, idOf(cookie));
        List<Map<String, Object>> attributes = jdbc.queryForList(
                "SELECT * FROM SPRING_SESSION_ATTRIBUTES WHERE SESSION_PRIMARY_ID = ?", row.get("PRIMARY_ID"));
        accountService.purgeUnverifiedLocalAccount(former);
        insert("SPRING_SESSION", row);
        attributes.forEach(attribute -> insert("SPRING_SESSION_ATTRIBUTES", attribute));
        return cookie;
    }

    private void insert(String table, Map<String, Object> row) {
        jdbc.update("INSERT INTO " + table + " (" + String.join(",", row.keySet()) + ") VALUES ("
                + String.join(",", row.keySet().stream().map(column -> "?").toList()) + ")", row.values().toArray());
    }

    private ResultActions settings(Cookie session) throws Exception {
        return mockMvc.perform(get("/settings").cookie(session));
    }

    private static String idOf(Cookie session) {
        return new String(Base64.getDecoder().decode(session.getValue()), StandardCharsets.UTF_8);
    }

    private Long accountIdIn(Cookie session) {
        return sessions.findById(idOf(session)).getAttribute(ACCOUNT_ID);
    }

    /** 이 기능이 없던 때에 만들어진 세션처럼 만든다. */
    private void forgetAccountId(Cookie session) {
        jdbc.update("DELETE FROM SPRING_SESSION_ATTRIBUTES WHERE ATTRIBUTE_NAME = ? AND SESSION_PRIMARY_ID = "
                + "(SELECT PRIMARY_ID FROM SPRING_SESSION WHERE SESSION_ID = ?)", ACCOUNT_ID, idOf(session));
    }

    private User resolveIn(HttpServletRequest request) {
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        Principal principal = () -> LOGIN_ID;
        return currentUserService.resolve(principal);
    }

    /** 두 요청이 같은 세션을 읽은 뒤 차례로 {@code work}를 하고 저장한다 — 실제 세션 필터로 지난다. */
    private void overlapped(Cookie session, FilterChain work) throws Exception {
        sessionFilter.doFilter(requestWith(session), new MockHttpServletResponse(), (outer, outerResponse) -> {
            assertThat(((HttpServletRequest) outer).getSession(false)).isNotNull(); // 먼저 읽어 둔다
            sessionFilter.doFilter(requestWith(session), new MockHttpServletResponse(), work);
            work.doFilter(outer, outerResponse);
        });
    }

    private static MockHttpServletRequest requestWith(Cookie session) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/settings");
        request.setCookies(session);
        return request;
    }
}
