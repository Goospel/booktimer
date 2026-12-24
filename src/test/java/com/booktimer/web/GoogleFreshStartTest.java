package com.booktimer.web;

import com.booktimer.book.Book;
import com.booktimer.book.BookRepository;
import com.booktimer.book.BookStatus;
import com.booktimer.security.LoginAttemptService;
import com.booktimer.testsupport.FakeGoogle;
import com.booktimer.testsupport.MessengerTest;
import com.booktimer.testsupport.MutableClock;
import com.booktimer.user.AccountService;
import com.booktimer.user.AuthProvider;
import com.booktimer.user.Role;
import com.booktimer.user.User;
import com.booktimer.user.UserRegistrationService;
import com.booktimer.user.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.not;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 웹 구글 로그인이 미인증 이메일 가입 계정을 만났을 때의 확인 단계 — 가짜 구글 왕복({@link FakeGoogle}) + 실제 세션 쿠키 + H2.
 *
 * <p>{@code @Transactional}을 달지 않는다 — 멈춤이 운영처럼 제 트랜잭션을 되돌려야 「계정이 그대로다」를 물을 수 있다.
 * 그래서 만든 계정은 {@link #cleanUp}이 지운다.
 */
@MessengerTest
class GoogleFreshStartTest {

    private static final String PASSWORD = "oldpw1234";
    private static final String FRESH_START = "그 계정을 지우고 구글로 새로 시작";
    private static final String IRREVERSIBLE = "되돌릴 수 없어요";
    private static final String WRONG_PASSWORD = "아이디 또는 비밀번호가 올바르지 않습니다.";
    private static final String GOOGLE_BUTTON = "/oauth2/authorization/google";
    private static final String MINE = "gfs.mine@gmail.com";
    private static final String OTHER = "gfs.other@gmail.com";

    @Autowired MockMvc mockMvc;
    @Autowired UserRepository userRepository;
    @Autowired UserRegistrationService registrationService;
    @Autowired AccountService accountService;
    @Autowired BookRepository bookRepository;
    @Autowired LoginAttemptService loginAttemptService;
    @Autowired MutableClock clock;
    @Autowired JdbcTemplate jdbc;

    @AfterEach
    void cleanUp() {
        userRepository.findByEmail(MINE).ifPresent(accountService::purgeUnverifiedLocalAccount);
        userRepository.findByEmail(OTHER).ifPresent(accountService::purgeUnverifiedLocalAccount);
        loginAttemptService.recordSuccess("127.0.0.1", "gfsmine"); // 틀린 비밀번호를 넣은 시험의 실패 수
    }

    private User unverified(String email, String loginId) {
        User u = registrationService.register(email, PASSWORD, loginId, "독서가", "Asia/Seoul", Role.USER,
                LocalDate.of(2026, 12, 24));
        bookRepository.saveAndFlush(Book.register(u, "읽던 책", null, null, null, null, null, BookStatus.READING));
        return u;
    }

    private FakeGoogle browser() {
        return new FakeGoogle(mockMvc);
    }

    private void assertHeld(FakeGoogle browser, String sub, User account) throws Exception {
        assertHeldFrom(GOOGLE_BUTTON, browser, sub, account);
    }

    private void assertHeldFrom(String start, FakeGoogle browser, String sub, User account) throws Exception {
        browser.loginFrom(start, sub, account.getEmail()).andExpect(redirectedUrl("/login?error"));
        browser.send(get("/login?error")).andExpect(redirectedUrl("/login")); // 새로고침해도 「비밀번호가 틀렸다」가 안 뜬다
        browser.send(get("/settings")).andExpect(redirectedUrl("/login")); // 로그인되지 않았다
        assertThat(userRepository.findById(account.getId())).isPresent();
        assertThat(bookRepository.countByUser(account)).isEqualTo(1);
    }

    private static ResultActions freshStart(FakeGoogle browser) throws Exception {
        return browser.send(post("/google-fresh-start").with(csrf()));
    }

    /** 중간 화면이 자동으로 넘어가는 주소 — 화면에 실린 것을 읽는다. */
    private static String continueUrl(ResultActions page) throws Exception {
        String html = page.andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        Matcher refresh = Pattern.compile("<meta http-equiv=\"refresh\" content=\"0;url=([^\"]+)\">").matcher(html);
        assertThat(refresh.find()).as("자동 이동").isTrue();
        assertThat(html).contains("href=\"" + refresh.group(1) + "\"").contains("구글로 이어가기");
        return refresh.group(1);
    }

    @Test
    @DisplayName("REQ-06 · 새로 시작은 방금 멈춘 구글 계정에 한 번만 통한다")
    void freshStartWorksOnceForTheHeldGoogleAccount() throws Exception {
        User mine = unverified(MINE, "gfsmine");
        FakeGoogle browser = browser();
        assertHeld(browser, "gfs-sub-1", mine);

        String next = continueUrl(freshStart(browser));
        browser.loginFrom(next, "gfs-sub-1", MINE)
                .andExpect(redirectedUrl("http://localhost/settings?continue")); // 앞서 막힌 화면으로 이어진다

        User created = userRepository.findByEmail(MINE).orElseThrow();
        assertThat(created.getId()).isNotEqualTo(mine.getId());
        assertThat(created.getAuthProvider()).isEqualTo(AuthProvider.GOOGLE);
        assertThat(created.getGoogleSub()).isEqualTo("gfs-sub-1");
        assertThat(userRepository.findById(mine.getId())).isEmpty();

        // 같은 브라우저 · 같은 구글 계정이라도 쓴 확인은 다시 통하지 않는다. 행만 지운다 —
        // AccountService로 지우면 세션도 끊겨, 확인이 남아 있었는지를 물을 수 없다.
        jdbc.update("delete from reading_timer where user_id = ?", created.getId());
        jdbc.update("delete from users where id = ?", created.getId());
        User again = unverified(MINE, "gfsmine");
        browser.loginFrom(next, "gfs-sub-1", MINE).andExpect(redirectedUrl("/login?error"));
        assertThat(userRepository.findById(again.getId())).isPresent();
    }

    @Test
    @DisplayName("REQ-06 · 확인 뒤 다른 미인증 계정의 구글이 오면 다시 멈추고, 앞 확인은 사라진다")
    void confirmationDoesNotCarryToAnotherGoogleAccount() throws Exception {
        User mine = unverified(MINE, "gfsmine");
        User other = unverified(OTHER, "gfsother");
        FakeGoogle browser = browser();
        assertHeld(browser, "gfs-sub-1", mine);
        String next = continueUrl(freshStart(browser));

        assertHeldFrom(next, browser, "gfs-sub-2", other);
        browser.send(get("/login")).andExpect(content().string(containsString("@gfsother")));

        assertHeldFrom(next, browser, "gfs-sub-1", mine);
    }

    @Test
    @DisplayName("REQ-06 · 확인한 뒤 돌아와 보통 구글 단추를 누르면 앞 확인은 통하지 않고 다시 묻는다")
    void ordinaryGoogleButtonAsksAgain() throws Exception {
        User mine = unverified(MINE, "gfsmine");
        FakeGoogle browser = browser();
        assertHeld(browser, "gfs-sub-1", mine);

        // 뒤로 온 화면은 브라우저가 저장해 둔 것일 수 있다 — 그 사이 서버에 온 요청이 없어도 다시 묻는다
        continueUrl(freshStart(browser));
        assertHeld(browser, "gfs-sub-1", mine);

        // 돌아와서 이어 쓰는 길(아이디 로그인)을 골랐을 때도
        continueUrl(freshStart(browser));
        browser.send(post("/login").with(csrf()).param("username", "gfsmine").param("password", PASSWORD))
                .andExpect(status().is3xxRedirection());
        browser.login("gfs-sub-1", MINE).andExpect(redirectedUrl("/login?error"));
        assertThat(userRepository.findById(mine.getId())).isPresent();
    }

    @Test
    @DisplayName("REQ-06 · 화면에서 누른 확인만 받는다")
    void onlyConfirmationFromTheScreenCounts() throws Exception {
        User mine = unverified(MINE, "gfsmine");
        FakeGoogle browser = browser();
        assertHeld(browser, "gfs-sub-1", mine);

        browser.send(post("/google-fresh-start")).andExpect(status().isForbidden());
        assertHeld(browser, "gfs-sub-1", mine); // 막힌 요청은 확인을 만들지 않는다

        freshStart(browser).andExpect(status().isOk()) // 양성 대조
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")));
        freshStart(browser()).andExpect(redirectedUrl("/login")); // 멈춘 적 없는 세션
    }

    @Test
    @DisplayName("REQ-06 · 멈춤과 확인은 10분 동안만 통한다")
    void holdAndConfirmationExpire() throws Exception {
        User mine = unverified(MINE, "gfsmine");
        Instant start = Instant.now();
        clock.set(start);
        FakeGoogle browser = browser();
        assertHeld(browser, "gfs-sub-1", mine);

        clock.set(start.plus(Duration.ofMinutes(10)));
        freshStart(browser).andExpect(redirectedUrl("/login"));
        browser.send(get("/login")).andExpect(content().string(not(containsString(FRESH_START))));

        clock.set(start.plus(Duration.ofMinutes(20)));
        assertHeld(browser, "gfs-sub-1", mine);
        clock.set(start.plus(Duration.ofMinutes(29))); // 멈춘 지 9분 — 아직 통한다
        String next = continueUrl(freshStart(browser));
        clock.set(start.plus(Duration.ofMinutes(39))); // 확인한 지 10분
        assertHeldFrom(next, browser, "gfs-sub-1", mine);

        clock.set(start.plus(Duration.ofMinutes(48)));
        next = continueUrl(freshStart(browser));
        clock.set(start.plus(Duration.ofMinutes(57))); // 멈춘 지 18분이지만 확인한 지 9분
        browser.loginFrom(next, "gfs-sub-1", MINE);
        assertThat(userRepository.findById(mine.getId())).isEmpty();
    }

    @Test
    @DisplayName("REQ-05 · 멈춘 화면이 아이디와 두 길을 보여 준다")
    void heldLoginScreenShowsAccountAndTwoWays() throws Exception {
        User mine = unverified(MINE, "gfsmine");
        FakeGoogle browser = browser();
        assertHeld(browser, "gfs-sub-1", mine);

        browser.send(get("/login")).andExpect(status().isOk())
                .andExpect(content().string(containsString("이 이메일로 만든 계정이 이미 있어요")))
                .andExpect(content().string(containsString("@gfsmine")))
                .andExpect(content().string(containsString("내 계정이 맞아요")))
                .andExpect(content().string(containsString("href=\"/password/forgot\"")))
                .andExpect(content().string(containsString("action=\"/google-fresh-start\"")))
                .andExpect(content().string(containsString(FRESH_START)))
                .andExpect(content().string(containsString(IRREVERSIBLE)))
                .andExpect(content().string(matchesPattern("(?s).*<form[^>]*data-confirm=\"[^\"]+\"[^>]*>(?:(?!</form>).)*" + FRESH_START + ".*")))
                .andExpect(content().string(matchesPattern("(?s).*<script(?=[^>]* nonce=\"[^\"]+\")[^>]* src=\"/js/confirm-submit\\.js\"[^>]*>.*")))
                .andExpect(content().string(not(containsString(WRONG_PASSWORD))));

        // 그 뒤 아이디 로그인을 틀리면 그 사실도 보인다 — 안내 판은 남는다
        browser.send(post("/login").with(csrf()).param("username", "gfsmine").param("password", "WRONGpw12"))
                .andExpect(redirectedUrl("/login?error"));
        browser.send(get("/login?error"))
                .andExpect(content().string(containsString(WRONG_PASSWORD)))
                .andExpect(content().string(containsString(FRESH_START)));

        browser().send(get("/login?error")) // 표시 없는 세션(대조)
                .andExpect(content().string(containsString(WRONG_PASSWORD)))
                .andExpect(content().string(not(containsString(FRESH_START))))
                .andExpect(content().string(not(containsString(IRREVERSIBLE))));
    }

    @Test
    @DisplayName("REQ-05 · 아이디가 없는 계정이면 아이디 문장을 빼고 두 길은 그대로 보여 준다")
    void heldLoginScreenWithoutLoginId() throws Exception {
        userRepository.saveAndFlush(User.of(MINE, "hash", "독서가", "Asia/Seoul", Role.USER));
        FakeGoogle browser = browser();
        browser.login("gfs-sub-1", MINE).andExpect(redirectedUrl("/login?error"));

        browser.send(get("/login?error")).andExpect(redirectedUrl("/login"));
        browser.send(get("/login"))
                .andExpect(content().string(containsString(FRESH_START)))
                .andExpect(content().string(containsString("이메일 인증을 아직 마치지 않아")))
                .andExpect(content().string(not(containsString("@null"))))
                .andExpect(content().string(not(containsString("계정이에요."))));
    }

    @Test
    @DisplayName("REQ-07 · 멈춘 구글 로그인은 로그인 실패로 세지 않고, 이어 쓰는 길이 열려 있다")
    void heldGoogleLoginsDoNotLockPasswordLogin() throws Exception {
        User mine = unverified(MINE, "gfsmine");
        FakeGoogle browser = browser();
        for (int i = 0; i <= LoginAttemptService.MAX_ATTEMPTS; i++) {
            assertHeld(browser, "gfs-sub-1", mine);
        }
        assertThat(loginAttemptService.isBlocked("127.0.0.1")).isFalse();

        browser.send(post("/login").with(csrf()).param("username", "gfsmine").param("password", PASSWORD))
                .andExpect(status().is3xxRedirection());
        browser.send(get("/settings")).andExpect(status().isOk());

        // 이메일 인증을 마치면 구글로도 같은 계정이 열린다
        mine.verifyEmail();
        userRepository.saveAndFlush(mine);
        FakeGoogle later = browser();
        later.login("gfs-sub-1", MINE).andExpect(redirectedUrl("/"));
        assertThat(userRepository.findByEmail(MINE).orElseThrow().getId()).isEqualTo(mine.getId());
        assertThat(bookRepository.countByUser(mine)).isEqualTo(1);
    }
}
