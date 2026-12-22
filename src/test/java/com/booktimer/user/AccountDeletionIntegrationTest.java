package com.booktimer.user;

import com.booktimer.auth.ApiTokenService;
import com.booktimer.book.Book;
import com.booktimer.book.BookRepository;
import com.booktimer.book.BookStatus;
import com.booktimer.book.StudyBook;
import com.booktimer.book.StudyBookRepository;
import com.booktimer.circle.Circle;
import com.booktimer.circle.CircleMember;
import com.booktimer.circle.CircleMemberRepository;
import com.booktimer.circle.CircleRepository;
import com.booktimer.follow.Follow;
import com.booktimer.follow.FollowRepository;
import com.booktimer.report.ReportReason;
import com.booktimer.report.ReportService;
import com.booktimer.session.ReadingGoalWaiver;
import com.booktimer.session.ReadingGoalWaiverRepository;
import com.booktimer.session.ReadingSession;
import com.booktimer.session.ReadingSessionRepository;
import com.booktimer.session.StudyDailyCheck;
import com.booktimer.session.StudyDailyCheckRepository;
import com.booktimer.session.StudySession;
import com.booktimer.session.StudySessionRepository;
import com.booktimer.story.Story;
import com.booktimer.story.StoryRepository;
import com.booktimer.study.StudyAiUsage;
import com.booktimer.study.StudyAiUsageRepository;
import com.booktimer.study.StudyPlanItem;
import com.booktimer.study.StudyPlanItemRepository;
import com.booktimer.study.StudyRecall;
import com.booktimer.study.StudyRecallRepository;
import com.booktimer.timer.ReadingGoalService;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

/**
 * 회원 탈퇴 통합 테스트 (실제 빈 + H2) — 책을 가진 사용자도 FK 위반 없이 탈퇴되는지 본다.
 *
 * <p>book은 user_id로 users를 FK 참조한다(cascade 없음). purge가 book을 안 지우면 유저 삭제 시
 * 제약 위반이 난다 — mock 단위테스트는 못 잡으므로 실제 스키마로 검증한다.
 */
@SpringBootTest
@Transactional
class AccountDeletionIntegrationTest {

    @Autowired
    private AccountService accountService;
    @Autowired
    private UserRepository userRepository;
    @Autowired
    private BookRepository bookRepository;
    @Autowired
    private StudyBookRepository studyBookRepository;
    @Autowired
    private ReportService reportService;
    @Autowired
    private ReadingGoalService goalService;
    @Autowired
    private ReadingGoalWaiverRepository waiverRepository;
    @Autowired
    private ReadingSessionRepository sessionRepository;
    @Autowired
    private StudySessionRepository studySessionRepository;
    @Autowired
    private StudyDailyCheckRepository studyDailyCheckRepository;
    @Autowired
    private StudyPlanItemRepository studyPlanItemRepository;
    @Autowired
    private StudyRecallRepository studyRecallRepository;
    @Autowired
    private StudyAiUsageRepository studyAiUsageRepository;
    @Autowired
    private StoryRepository storyRepository;
    @Autowired
    private FollowRepository followRepository;
    @Autowired
    private PasswordEncoder passwordEncoder;
    @Autowired
    private FindByIndexNameSessionRepository<? extends Session> sessions;
    @Autowired
    private ApiTokenService apiTokenService;
    @Autowired
    private TossLinkCodeRepository tossLinkCodeRepository;
    @Autowired
    private TossUserProvisioningService tossUserProvisioningService;
    @Autowired
    private EntityManager entityManager;
    @Autowired
    private CircleRepository circleRepository;
    @Autowired
    private CircleMemberRepository circleMemberRepository;

    @Test
    @DisplayName("책을 가진 사용자가 탈퇴해도 FK 위반 없이 계정·책이 삭제된다")
    void deleteAccount_withBooks_succeeds() {
        String email = "owner@booktimer.com";
        User user = userRepository.saveAndFlush(
                User.of(email, passwordEncoder.encode("rawpw1234"), "책주인", "Asia/Seoul", Role.USER));
        bookRepository.saveAndFlush(
                Book.register(user, "내 책", null, null, null, null, null, BookStatus.READING));

        // book FK가 정리되지 않으면 여기서 제약 위반 예외가 난다(쿼리 시 flush 강제).
        assertThatCode(() -> {
            accountService.deleteAccount(email, "rawpw1234");
            assertThat(userRepository.findByEmail(email)).isEmpty();
        }).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("신고를 했거나 당한 사용자도 FK 위반 없이 탈퇴된다(report 정리)")
    void deleteAccount_withReports_succeeds() {
        User reporter = userRepository.saveAndFlush(
                User.of("reporter@booktimer.com", passwordEncoder.encode("rawpw1234"), "신고자", "Asia/Seoul", Role.USER));
        User target = userRepository.saveAndFlush(
                User.of("victim@booktimer.com", passwordEncoder.encode("rawpw1234"), "피신고", "Asia/Seoul", Role.USER));
        reportService.report(reporter, target, ReportReason.SPAM, null);

        // report.reporter_id / reported_id 가 users 를 FK 참조한다 — purge 가 정리 안 하면 위반.
        assertThatCode(() -> {
            accountService.deleteAccount("reporter@booktimer.com", "rawpw1234"); // 신고한 쪽 탈퇴
            accountService.deleteAccount("victim@booktimer.com", "rawpw1234");   // 신고당한 쪽 탈퇴
            assertThat(userRepository.findByEmail("reporter@booktimer.com")).isEmpty();
            assertThat(userRepository.findByEmail("victim@booktimer.com")).isEmpty();
        }).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("목표 변경 이력(reading_goal_change)을 가진 사용자도 FK 위반 없이 탈퇴된다")
    void deleteAccount_withGoalChangeHistory_succeeds() {
        String email = "goal@booktimer.com";
        User user = userRepository.saveAndFlush(
                User.of(email, passwordEncoder.encode("rawpw1234"), "목표러", "Asia/Seoul", Role.USER));
        goalService.record(user, 1800L);   // 실유저가 온보딩/설정에서 행을 만드는 바로 그 진입점 (N-055 정신)

        // reading_goal_change FK가 정리되지 않으면 flush 시 제약 위반 → findByEmail 쿼리가 flush를 강제한다.
        assertThatCode(() -> {
            accountService.deleteAccount(email, "rawpw1234");
            assertThat(userRepository.findByEmail(email)).isEmpty();
        }).doesNotThrowAnyException();
    }

    /**
     * 미니앱 탈퇴(토스 재인증 경로)의 FK 스모크 — 자식이 여러 갈래로 달린 계정을 실제로 지워 본다.
     *
     * <p>확인 게이트 자체는 mock 단위테스트가 덮는다. 여기서 재는 것은 <b>게이트를 통과한 뒤의 purge가
     * 실 스키마에서 끝까지 간다</b>는 것 하나다 — 세션·책·스토리·열람기록·팔로우가 전부 users(또는 서로)를
     * FK 참조하므로, 순서가 하나만 틀려도 flush 시점에 제약 위반으로 터진다. mock은 FK를 모른다(T-023·T-029).
     */
    @Test
    @DisplayName("미니앱 탈퇴: 세션·책·여백 글·팔로우를 가진 토스 계정도 FK 위반 없이 전부 삭제된다")
    void deleteTossVerifiedAccount_withChildren_succeeds() {
        User me = userRepository.saveAndFlush(
                withTossKey(User.ofOAuth("toss-quit@noreply.booktimer.app", "토스유저", "Asia/Seoul",
                        Role.USER, AuthProvider.TOSS), "uk-quit"));
        User friend = userRepository.saveAndFlush(
                User.of("friend@booktimer.com", passwordEncoder.encode("rawpw1234"), "친구", "Asia/Seoul", Role.USER));

        Book book = Book.register(me, "탈퇴 전에 읽던 책", null, null, null, null, null, BookStatus.READING);
        book.makePublic(); // 여백은 공개 책에만 열린다(Story.of의 불변식)
        bookRepository.saveAndFlush(book);
        // 세션은 book을 FK 참조한다 — 책보다 뒤에 지우면 위반이다.
        sessionRepository.saveAndFlush(ReadingSession.start(me, Instant.now().minusSeconds(3600), book));
        // 여백의 글도 book을 FK 참조한다 — 책보다 먼저 지워야 한다.
        storyRepository.saveAndFlush(Story.of(me, "오늘로 마지막 기록.", book, "paper"));
        // 팔로우는 양방향 — 내가 건 것과 남이 나에게 건 것 둘 다 정리돼야 한다.
        followRepository.saveAndFlush(Follow.of(me, friend));
        followRepository.saveAndFlush(Follow.of(friend, me));

        assertThatCode(() -> {
            accountService.deleteTossVerifiedAccount(me, "uk-quit");
            assertThat(userRepository.findByTossUserKey("uk-quit")).isEmpty();
        }).doesNotThrowAnyException();

        // 남의 계정은 그대로 — 탈퇴가 이웃까지 쓸어가지 않는다.
        assertThat(userRepository.findByEmail("friend@booktimer.com")).isPresent();
    }

    @Test
    @DisplayName("REQ-11 · 옛 웹 로그인 코드가 남은 토스 계정도 탈퇴된다")
    void deleteTossVerifiedAccount_withLeftoverWebLoginCode_succeeds() {
        User me = userRepository.saveAndFlush(withTossKey(User.ofOAuth("toss-oldcode@noreply.booktimer.app", "토스유저",
                "Asia/Seoul", Role.USER, AuthProvider.TOSS), "uk-oldcode"));
        // 발급 경로는 없어졌지만 운영 DB에는 이런 행이 남는다 — Purpose.WEB_LOGIN을 지우면 여기서 컴파일이 깨진다(지우지 말 것: TossLinkCode 주석).
        tossLinkCodeRepository.saveAndFlush(TossLinkCode.issue(
                me, "e".repeat(64), Instant.parse("2026-10-01T00:00:00Z"), TossLinkCode.Purpose.WEB_LOGIN));
        entityManager.clear(); // 영속성 컨텍스트가 대신 답하지 않게 비운다 — 탈퇴가 그 행을 DB에서 실제로 읽어(파생 삭제) 지워야 한다
        User fresh = userRepository.findById(me.getId()).orElseThrow();

        assertThatCode(() -> {
            accountService.deleteTossVerifiedAccount(fresh, "uk-oldcode");
            assertThat(userRepository.findByTossUserKey("uk-oldcode")).isEmpty(); // 이 조회가 flush를 일으켜 FK 위반이면 여기서 터진다
        }).doesNotThrowAnyException();
    }

    // ── 토스 연결 끊기 콜백(비게임 체크리스트 82·83) — 실 스키마로 FK·유니크까지 본다 ─────────────

    @Test
    @DisplayName("REQ-03 · 연결 끊기: 토스로만 쓰던 계정은 세션·책·여백 글·팔로우까지 FK 위반 없이 전부 삭제된다")
    void unlinkToss_tossOnlyAccount_isPurgedWithChildren() {
        User me = userRepository.saveAndFlush(
                withTossKey(User.ofOAuth("toss-unlink@noreply.booktimer.app", "토스유저", "Asia/Seoul",
                        Role.USER, AuthProvider.TOSS), "uk-unlink"));
        User friend = userRepository.saveAndFlush(
                User.of("friend-unlink@booktimer.com", passwordEncoder.encode("rawpw1234"), "친구", "Asia/Seoul", Role.USER));
        Book book = Book.register(me, "끊기 전에 읽던 책", null, null, null, null, null, BookStatus.READING);
        book.makePublic();
        bookRepository.saveAndFlush(book);
        sessionRepository.saveAndFlush(ReadingSession.start(me, Instant.now().minusSeconds(3600), book));
        storyRepository.saveAndFlush(Story.of(me, "마지막 기록.", book, "paper"));
        followRepository.saveAndFlush(Follow.of(me, friend));
        followRepository.saveAndFlush(Follow.of(friend, me));

        assertThat(accountService.unlinkToss("uk-unlink")).isEqualTo(AccountService.TossUnlinkOutcome.PURGED);
        assertThat(userRepository.findByTossUserKey("uk-unlink")).isEmpty(); // 쿼리가 flush를 강제 — FK 위반이면 여기서 터진다
        // 키만 비우고 PURGED를 돌려줘도 위 두 줄은 통과한다 — 계정과 기록이 실제로 사라졌는지 본다(리뷰 1회차 N26).
        assertThat(userRepository.findById(me.getId())).isEmpty();
        assertThat(bookRepository.findById(book.getId())).isEmpty();
        assertThat(userRepository.findByEmail("friend-unlink@booktimer.com")).isPresent();
    }

    @Test
    @DisplayName("REQ-04 · 연결 끊기: 웹 계정은 기록을 남기고 토스 신원·미니앱 토큰·연결 코드·웹 세션만 끝낸다")
    void unlinkToss_webAccount_isSeveredButKept() {
        User user = User.of("web-unlink@booktimer.com", passwordEncoder.encode("rawpw1234"), "웹유저", "Asia/Seoul", Role.USER);
        user.assignLoginId("webunlink");
        user = userRepository.saveAndFlush(withTossKey(user, "uk-unlink-web"));
        Book book = bookRepository.saveAndFlush(
                Book.register(user, "남아야 할 책", null, null, null, null, null, BookStatus.READING));
        String token = apiTokenService.issue(user);
        // 웹 로그인 코드 발급 서비스를 쓰지 않는다 — ① 서버 정리 PR이 그 메서드를 지운다(통합 계획 K1).
        // 직접 저장한 행은 운영 DB에 남는 옛 웹 로그인 코드 행과 같은 꼴이다.
        tossLinkCodeRepository.saveAndFlush(TossLinkCode.issue(user, "d".repeat(64),
                Instant.parse("2099-01-01T00:00:00Z"), TossLinkCode.Purpose.WEB_LOGIN));
        String sessionId = createSession(sessions, "webunlink");

        assertThat(accountService.unlinkToss("uk-unlink-web")).isEqualTo(AccountService.TossUnlinkOutcome.SEVERED);

        User kept = userRepository.findById(user.getId()).orElseThrow();
        assertThat(kept.getTossUserKey()).isNull();
        assertThat(apiTokenService.authenticate(token)).isEmpty();
        assertThat(tossLinkCodeRepository.findByUserAndUsedAtIsNull(kept)).isEmpty();
        assertThat(sessions.findById(sessionId)).isNull();
        assertThat(bookRepository.findById(book.getId())).isPresent();
    }

    /**
     * 위 둘은 LOCAL과 미인증 TOSS만 거친다 — 두 갈래에선 {@code canSignInWithoutToss()}와 {@code isLocalAccount()}가
     * 같은 답을 내서, 판정을 잘못 바꿔도 다른 테스트가 전부 통과한다. 구글로 웹을 쓰다 토스를 연결한 사람의 기록이
     * 연결을 끊는 순간 지워지는 것을 이 테스트만 잡는다(결과 단언을 맨 앞에 — 돌연변이 메시지가 그 줄에서 나오게).
     */
    @Test
    @DisplayName("REQ-04 · 연결 끊기: 구글 계정과 이메일 인증한 토스 계정도 지우지 않고 연결만 끊는다")
    void unlinkToss_googleAndVerifiedTossAccounts_areSevered() {
        User google = userRepository.saveAndFlush(withTossKey(User.ofOAuth("google-unlink@booktimer.com", "구글유저",
                "Asia/Seoul", Role.USER, AuthProvider.GOOGLE), "uk-unlink-google"));
        bookRepository.saveAndFlush(Book.register(google, "구글 책", null, null, null, null, null, BookStatus.READING));
        User tossVerifiedFixture = User.ofOAuth("toss-verified@booktimer.com", "토스유저", "Asia/Seoul",
                Role.USER, AuthProvider.TOSS);
        tossVerifiedFixture.verifyEmail();
        User tossVerified = userRepository.saveAndFlush(withTossKey(tossVerifiedFixture, "uk-unlink-tossv"));
        bookRepository.saveAndFlush(Book.register(tossVerified, "인증 토스 책", null, null, null, null, null, BookStatus.READING));

        assertThat(accountService.unlinkToss("uk-unlink-google")).as("구글 계정")
                .isEqualTo(AccountService.TossUnlinkOutcome.SEVERED);
        assertThat(accountService.unlinkToss("uk-unlink-tossv")).as("이메일 인증한 토스 계정")
                .isEqualTo(AccountService.TossUnlinkOutcome.SEVERED);

        for (User u : new User[]{google, tossVerified}) {
            User kept = userRepository.findById(u.getId()).orElseThrow();
            assertThat(kept.getTossUserKey()).isNull();
            assertThat(bookRepository.findByUserOrderByCreatedAtDesc(kept)).hasSize(1);
        }
    }

    @Test
    @DisplayName("REQ-06 · 연결 끊기: 정책 ②로 합성 주소를 쓰던 웹 계정은 그 주소를 놓아, 같은 토스 신원이 새로 가입할 수 있다")
    void unlinkToss_releasesSyntheticEmail_soSameTossIdentityCanRegister() {
        String synthetic = TossUserProvisioningService.syntheticEmail("443731105");
        // 정책 ② 재배정이 운영에 남기는 꼴 — 미인증 LOCAL · 그 키의 합성 주소 · 키 있음.
        User old = userRepository.saveAndFlush(withTossKey(
                User.of(synthetic, passwordEncoder.encode("rawpw1234"), "비켜난웹", "Asia/Seoul", Role.USER), "443731105"));
        // login_id가 없어 principal이 합성 주소다 — 무효화를 주소 옮기기보다 뒤에 하면 새 주소로 찾아 이 세션을 놓친다.
        String sessionId = createSession(sessions, synthetic);

        assertThat(accountService.unlinkToss("443731105")).isEqualTo(AccountService.TossUnlinkOutcome.SEVERED);
        assertThat(sessions.findById(sessionId)).isNull();
        // 가입 시도를 이메일 단언보다 앞에 — 주소를 안 놓았으면 여기서 uk_users_email 위반으로 깨진다.
        assertThatCode(() -> {
            tossUserProvisioningService.register("443731105", null);
            userRepository.flush();
        }).doesNotThrowAnyException();
        assertThat(userRepository.findByTossUserKey("443731105").orElseThrow().getEmail()).isEqualTo(synthetic);
        assertThat(userRepository.findById(old.getId()).orElseThrow().getEmail())
                .isEqualTo("toss-443731105-" + old.getId() + "@noreply.booktimer.app");
    }

    @Test
    @DisplayName("REQ-07 · 연결 끊기: 모르는·이미 끊긴 userKey는 NOT_FOUND이고 아무것도 바꾸지 않는다")
    void unlinkToss_unknownOrAlreadyUnlinked_isNotFound() {
        User user = userRepository.saveAndFlush(withTossKey(
                User.of("again-unlink@booktimer.com", passwordEncoder.encode("rawpw1234"), "또끊음", "Asia/Seoul", Role.USER),
                "uk-unlink-again"));
        bookRepository.saveAndFlush(Book.register(user, "그대로 책", null, null, null, null, null, BookStatus.READING));
        assertThat(accountService.unlinkToss("uk-unlink-again")).isEqualTo(AccountService.TossUnlinkOutcome.SEVERED);

        assertThat(accountService.unlinkToss("uk-unlink-again")).isEqualTo(AccountService.TossUnlinkOutcome.NOT_FOUND);
        assertThat(accountService.unlinkToss("uk-never-seen")).isEqualTo(AccountService.TossUnlinkOutcome.NOT_FOUND);
        User kept = userRepository.findById(user.getId()).orElseThrow();
        assertThat(kept.getEmail()).isEqualTo("again-unlink@booktimer.com");
        assertThat(bookRepository.findByUserOrderByCreatedAtDesc(kept)).hasSize(1);
    }

    /** {@code toss_user_key}는 생성자로 못 넣는다 — 웹 연결과 같은 진입점({@code linkTossUserKey})으로 채운다. */
    private User withTossKey(User user, String userKey) {
        user.linkTossUserKey(userKey);
        return user;
    }

    /**
     * 공부 원장(study_session)도 users를 FK 참조한다 — 독서와 <b>다른 테이블</b>이라 purge가 따로
     * 지워야 하고, 빠지면 <b>공부 기록을 가진 사람만</b> 탈퇴가 실패한다. 그 부류가 정확히
     * {@code author_affection} 누락으로 운영 27명 중 2명이 탈퇴 불가였던 자리다(2026-08-15).
     *
     * <p>mock 단위테스트는 FK를 모른다(T-023·T-029) — 실 스키마로만 잡힌다.
     */
    @Test
    @DisplayName("공부 기록(study_session)을 가진 사용자도 FK 위반 없이 탈퇴된다")
    void deleteAccount_withStudySession_succeeds() {
        String email = "studyquit@booktimer.com";
        User user = userRepository.saveAndFlush(
                User.of(email, passwordEncoder.encode("rawpw1234"), "공부하던이", "Asia/Seoul", Role.USER));
        StudySession session = StudySession.start(user, Instant.now().minusSeconds(3600));
        session.end(Instant.now().minusSeconds(1800));
        studySessionRepository.saveAndFlush(session);

        // study_session.user_id FK가 정리되지 않으면 flush 시 제약 위반.
        assertThatCode(() -> {
            accountService.deleteAccount(email, "rawpw1234");
            assertThat(userRepository.findByEmail(email)).isEmpty();
        }).doesNotThrowAnyException();
    }

    /**
     * <b>책이 붙은</b> 공부 세션은 FK가 둘이다({@code user_id → users}, {@code book_id → study_book}) —
     * purge가 세션보다 책을 먼저 지우면 그 순서만으로 탈퇴가 깨진다. 「공부 책을 쓰는 사람만」 못 나가는
     * 부류라, 책 없는 세션 픽스처로는 영영 안 잡힌다(mock은 FK를 아예 모른다 — T-023·T-029).
     */
    @Test
    @DisplayName("책이 붙은 공부 세션을 가진 사용자도 FK 위반 없이 탈퇴된다(세션 → 책 순서)")
    void deleteAccount_withBookLinkedStudySession_succeeds() {
        String email = "studybookquit@booktimer.com";
        User user = userRepository.saveAndFlush(
                User.of(email, passwordEncoder.encode("rawpw1234"), "책으로공부한이", "Asia/Seoul", Role.USER));
        StudyBook book = studyBookRepository.saveAndFlush(
                StudyBook.register(user, "정보처리기사 실기", "저자", null, null, null, null));
        StudySession session = StudySession.start(user, Instant.now().minusSeconds(3600), book);
        session.end(Instant.now().minusSeconds(1800));
        studySessionRepository.saveAndFlush(session);

        // study_session.book_id FK가 정리되지 않으면(책을 먼저 지우면) flush 시 제약 위반.
        assertThatCode(() -> {
            accountService.deleteAccount(email, "rawpw1234");
            assertThat(userRepository.findByEmail(email)).isEmpty();
        }).doesNotThrowAnyException();
    }

    /**
     * 공부 <b>일정 체크</b>(study_daily_check)도 같은 부류다 — 세션과 별개 테이블이라 purge에 한 줄이
     * 더 필요하고, 빠지면 「달력을 한 번이라도 눌러 본 사람만」 탈퇴가 실패한다.
     *
     * <p>mock으로는 영영 못 잡는다(FK를 모른다 — T-023·T-029). 1차 리뷰 W-3의 교훈 그대로 실 H2다.
     */
    @Test
    @DisplayName("공부 일정 체크(study_daily_check)를 가진 사용자도 FK 위반 없이 탈퇴된다")
    void deleteAccount_withStudyDailyCheck_succeeds() {
        String email = "studycheckquit@booktimer.com";
        User user = userRepository.saveAndFlush(
                User.of(email, passwordEncoder.encode("rawpw1234"), "체크하던이", "Asia/Seoul", Role.USER));
        studyDailyCheckRepository.saveAndFlush(
                StudyDailyCheck.of(user, LocalDate.now().minusDays(1), true));

        // study_daily_check.user_id FK가 정리되지 않으면 flush 시 제약 위반.
        assertThatCode(() -> {
            accountService.deleteAccount(email, "rawpw1234");
            assertThat(userRepository.findByEmail(email)).isEmpty();
        }).doesNotThrowAnyException();
    }

    /**
     * 공부 <b>서재</b>(study_book)도 같은 부류다 — 독서 책({@code book})과 별개 테이블이라 purge에 한 줄이
     * 더 필요하고, 빠지면 「공부 책을 한 권이라도 담은 사람만」 탈퇴가 실패한다.
     *
     * <p>mock으로는 영영 못 잡는다(FK를 모른다 — T-023·T-029). study_session·study_daily_check와 같은 규율.
     */
    @Test
    @DisplayName("공부 책(study_book)을 가진 사용자도 FK 위반 없이 탈퇴된다")
    void deleteAccount_withStudyBook_succeeds() {
        String email = "studybookquit@booktimer.com";
        User user = userRepository.saveAndFlush(
                User.of(email, passwordEncoder.encode("rawpw1234"), "수험생", "Asia/Seoul", Role.USER));
        studyBookRepository.saveAndFlush(
                StudyBook.register(user, "정보처리기사 실기", null, null, null, null, null));

        // study_book.user_id FK가 정리되지 않으면 flush 시 제약 위반.
        assertThatCode(() -> {
            accountService.deleteAccount(email, "rawpw1234");
            assertThat(userRepository.findByEmail(email)).isEmpty();
        }).doesNotThrowAnyException();
    }

    /**
     * 공부 <b>일정</b>(study_plan_item)은 FK가 둘이라 정리 <b>순서</b>까지 걸려 있다 —
     * {@code user_id → users}와 {@code book_id → study_book}. 그래서 일정을 study_book보다 <b>앞</b>에
     * 지워야 하고, 뒤로 가면 「공부 책에 일정을 걸어 둔 사람만」 탈퇴가 실패한다(story ↔ book과 같은 함정).
     *
     * <p>{@code FlywayMigrationTest}는 「FK 있는 테이블 == purge 목록」만 대조한다 — 목록에 이름이 있어도
     * purge 코드에 줄이 없으면 초록이다. 그 사각을 여기서 실제 삭제로 닫는다.
     */
    @Test
    @DisplayName("공부 책에 걸린 일정(study_plan_item)을 가진 사용자도 FK 위반 없이 탈퇴된다(일정 → 책 순서)")
    void deleteAccount_withStudyPlanItem_succeeds() {
        String email = "studyplanquit@booktimer.com";
        User user = userRepository.saveAndFlush(
                User.of(email, passwordEncoder.encode("rawpw1234"), "계획하던이", "Asia/Seoul", Role.USER));
        StudyBook book = studyBookRepository.saveAndFlush(
                StudyBook.register(user, "정보처리기사 실기", null, null, null, null, null));
        studyPlanItemRepository.saveAndFlush(
                StudyPlanItem.of(user, LocalDate.now(), book, "정보처리기사 실기", "3장 함수 p.45-70"));

        // study_plan_item의 두 FK가 순서대로 정리되지 않으면 flush 시 제약 위반.
        assertThatCode(() -> {
            accountService.deleteAccount(email, "rawpw1234");
            assertThat(userRepository.findByEmail(email)).isEmpty();
        }).doesNotThrowAnyException();
    }

    /**
     * 백지복습(study_recall)도 FK가 둘이라 {@code study_plan_item}과 <b>같은 순서 함정</b>을 진다 —
     * {@code user_id → users}와 {@code book_id → study_book}. 글을 study_book보다 <b>앞</b>에 지워야 하고,
     * 뒤로 가면 「공부 책에 백지복습을 걸어 둔 사람만」 탈퇴가 실패한다.
     *
     * <p>상한 카운터(study_ai_usage)도 같은 픽스처에 태운다 — 별개 테이블이라 purge에 줄이 하나 더
     * 필요하고, 빠지면 「AI 분석을 한 번이라도 시도한 사람만」 못 나간다. 두 테이블을 한 사용자에 함께
     * 매다는 것이 요점이다: 실제 사용자가 그 모양이고, 그래야 <b>순서</b>까지 한 번에 잠긴다.
     *
     * <p>{@code AccountServiceTest}의 {@code inOrder} 단언은 mock이라 FK를 모른다(T-023·T-029) —
     * 목록에 이름만 있고 purge 코드에 줄이 없어도, 순서가 틀려도 거기선 초록이다. 그 사각을 여기서 닫는다.
     */
    @Test
    @DisplayName("공부 책에 걸린 백지복습(study_recall)과 AI 상한 행을 가진 사용자도 FK 위반 없이 탈퇴된다(복습 → 책 순서)")
    void deleteAccount_withStudyRecallAndAiUsage_succeeds() {
        String email = "studyrecallquit@booktimer.com";
        User user = userRepository.saveAndFlush(
                User.of(email, passwordEncoder.encode("rawpw1234"), "복습하던이", "Asia/Seoul", Role.USER));
        StudyBook book = studyBookRepository.saveAndFlush(
                StudyBook.register(user, "정보처리기사 실기", null, null, null, null, null));
        studyRecallRepository.saveAndFlush(StudyRecall.of(user, LocalDate.now(), book,
                "정보처리기사 실기", "3장 함수", "함수는 입력을 받아 출력을 낸다", StudyRecall.Source.TEXT));
        studyAiUsageRepository.saveAndFlush(
                StudyAiUsage.of(user, LocalDate.now(), StudyAiUsage.Kind.ANALYZE));

        // study_recall의 두 FK(+ study_ai_usage.user_id)가 순서대로 정리되지 않으면 flush 시 제약 위반.
        assertThatCode(() -> {
            accountService.deleteAccount(email, "rawpw1234");
            assertThat(userRepository.findByEmail(email)).isEmpty();
        }).doesNotThrowAnyException();
    }

    /**
     * 모임 기능은 2026-12-21 보류로 되돌렸지만 V112 표(circle · circle_member)는 운영에 남는다 — 그 행을 가진 사용자의
     * 탈퇴를 막지 않게 purge의 두 줄(회원 줄 지우기 · 진행자 비우기)을 남겼다. 이 줄들을 재던 시험(AppCircleApiTest)은
     * 되돌림과 함께 빠져 여기서 실 스키마로 잠근다 — {@code FlywayMigrationTest}의 FK 대조는 목록만 본다.
     */
    @Test
    @DisplayName("모임 진행자 · 회원 줄을 가진 사용자도 FK 위반 없이 탈퇴되고, 모임은 진행자 없이 남는다")
    void deleteAccount_withCircleHostAndMember_succeeds() {
        String email = "circlehost@booktimer.com";
        User host = userRepository.saveAndFlush(
                User.of(email, passwordEncoder.encode("rawpw1234"), "진행자", "Asia/Seoul", Role.USER));
        User other = userRepository.saveAndFlush(
                User.of("circlemate@booktimer.com", passwordEncoder.encode("rawpw1234"), "회원", "Asia/Seoul", Role.USER));
        Circle circle = circleRepository.saveAndFlush(Circle.of("기수 모임", "소개", LocalDate.now(), null, null, null,
                null, host, Instant.now()));
        circleMemberRepository.saveAndFlush(CircleMember.of(circle.getId(), host, CircleMember.Source.GRANT, false, Instant.now()));
        circleMemberRepository.saveAndFlush(CircleMember.of(circle.getId(), other, CircleMember.Source.GRANT, false, Instant.now()));

        // circle.host_user_id · circle_member.user_id FK가 정리되지 않으면 flush 시 제약 위반.
        assertThatCode(() -> {
            accountService.deleteAccount(email, "rawpw1234");
            assertThat(userRepository.findByEmail(email)).isEmpty();
        }).doesNotThrowAnyException();
        entityManager.clear();

        assertThat(circleRepository.findById(circle.getId()).orElseThrow().getHostId()).isNull();
        assertThat(circleMemberRepository.findByCircleIdAndUserId(circle.getId(), host.getId())).isEmpty();
        assertThat(circleMemberRepository.findByCircleIdAndUserId(circle.getId(), other.getId())).isPresent(); // 이웃 줄은 남는다
    }

    @Test
    @DisplayName("밀린 하루 용서권(reading_goal_waiver)을 가진 사용자도 FK 위반 없이 탈퇴된다")
    void deleteAccount_withGoalWaiver_succeeds() {
        String email = "waiver@booktimer.com";
        User user = userRepository.saveAndFlush(
                User.of(email, passwordEncoder.encode("rawpw1234"), "용서받은이", "Asia/Seoul", Role.USER));
        waiverRepository.saveAndFlush(ReadingGoalWaiver.create(
                user, LocalDate.now().minusDays(2), LocalDate.now()));

        // reading_goal_waiver.user_id FK가 정리되지 않으면 flush 시 제약 위반(T-029 계열).
        assertThatCode(() -> {
            accountService.deleteAccount(email, "rawpw1234");
            assertThat(userRepository.findByEmail(email)).isEmpty();
        }).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("탈퇴하면 그 사용자의 로그인 세션도 사라진다 — 계정 없는 유령 세션을 남기지 않는다")
    void deleteAccount_removesLoginSessions() {
        String email = "ghost@booktimer.com";
        User user = User.of(email, passwordEncoder.encode("rawpw1234"), "유령", "Asia/Seoul", Role.USER);
        user.assignLoginId("ghostid");
        userRepository.saveAndFlush(user);
        String sessionId = createSession(sessions, "ghostid");

        accountService.deleteAccount(email, "rawpw1234");

        // 세션은 users와 FK로 묶여 있지 않아 계정을 지워도 남는다 — 남으면 계정 없는 principal이
        // 인증된 채로 떠다닌다(운영 실측: testid 삭제 후 616건 잔존).
        assertThat(sessions.findById(sessionId)).isNull();
    }

    /** principal 이름으로 인덱싱된 세션을 실 저장소에 하나 만든다. */
    private static <S extends Session> String createSession(SessionRepository<S> repo, String principalName) {
        S session = repo.createSession();
        session.setAttribute(FindByIndexNameSessionRepository.PRINCIPAL_NAME_INDEX_NAME, principalName);
        repo.save(session);
        return session.getId();
    }
}
