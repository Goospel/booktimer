package com.booktimer.user;

import com.booktimer.auth.ApiTokenRepository;
import com.booktimer.blog.BlogPostRepository;
import com.booktimer.blog.BlogSentenceRepository;
import com.booktimer.blog.BlogSentenceRevRepository;
import com.booktimer.blog.BlogCommentRepository;
import com.booktimer.blog.BlogReportRepository;
import com.booktimer.blog.QuoteBoxRepository;
import com.booktimer.circle.CircleMemberRepository;
import com.booktimer.circle.CircleRepository;
import com.booktimer.block.BlockRepository;
import com.booktimer.chat.ChatMessageRepository;
import com.booktimer.chat.ChatRoomRepository;
import com.booktimer.book.BookRepository;
import com.booktimer.book.StudyBookRepository;
import com.booktimer.email.EmailTokenRepository;
import com.booktimer.feedback.FeedbackRepository;
import com.booktimer.follow.FollowRepository;
import com.booktimer.personality.ReadingPersonalityCacheRepository;
import com.booktimer.report.ReportRepository;
import com.booktimer.security.SessionInvalidator;
import com.booktimer.session.ReadingGoalWaiverRepository;
import com.booktimer.session.ReadingSessionRepository;
import com.booktimer.session.StudyDailyCheckRepository;
import com.booktimer.session.StudySessionRepository;
import com.booktimer.story.StoryLikeRepository;
import com.booktimer.story.StoryRepository;
import com.booktimer.study.StudyAiUsageRepository;
import com.booktimer.study.StudyNoteImageRepository;
import com.booktimer.study.StudyNoteRepository;
import com.booktimer.study.StudyPlanItemRepository;
import com.booktimer.study.StudyRecallRepository;
import com.booktimer.timer.ReadingGoalChangeRepository;
import com.booktimer.timer.ReadingTimerRepository;
import com.booktimer.writing.WritingDraftRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.Locale;
import java.util.Optional;

/**
 * 계정 보안 유스케이스 — 비밀번호 변경, 회원 탈퇴.
 *
 * <p>둘 다 <b>현재 비밀번호 재확인</b>을 전제로 한다(세션이 살아있어도 민감한 작업은 다시 묻는다).
 * 비밀번호 검증은 {@link PasswordEncoder#matches}, 새 비밀번호 해싱은 {@code encode}로 위임하고,
 * 도메인 교체는 {@link User#changePassword}가 책임진다(엔티티는 평문을 받지 않는다).
 *
 * <p>탈퇴는 연관 cascade가 없으므로 FK 순서대로 <b>세션 → 타이머 → 유저</b> 순으로 지운다.
 */
@Service
@Transactional
public class AccountService {

    private static final Logger log = LoggerFactory.getLogger(AccountService.class);

    private final UserRepository userRepository;
    private final ReadingTimerRepository timerRepository;
    private final ReadingGoalChangeRepository goalChangeRepository;
    private final ReadingGoalWaiverRepository goalWaiverRepository;
    private final ReadingSessionRepository sessionRepository;
    private final StudySessionRepository studySessionRepository;
    private final StudyDailyCheckRepository studyDailyCheckRepository;
    private final StudyPlanItemRepository studyPlanItemRepository;
    private final StudyRecallRepository studyRecallRepository;
    private final StudyNoteRepository studyNoteRepository;
    private final StudyNoteImageRepository studyNoteImageRepository;
    private final StudyAiUsageRepository studyAiUsageRepository;
    private final FollowRepository followRepository;
    private final BlockRepository blockRepository;
    private final ReportRepository reportRepository;
    private final BookRepository bookRepository;
    private final StudyBookRepository studyBookRepository;
    private final ReadingPersonalityCacheRepository personalityCacheRepository;
    private final FeedbackRepository feedbackRepository;
    private final EmailTokenRepository emailTokenRepository;
    private final StoryRepository storyRepository;
    private final StoryLikeRepository storyLikeRepository;
    private final ApiTokenRepository apiTokenRepository;
    private final TossLinkCodeRepository tossLinkCodeRepository;
    private final ChatMessageRepository chatMessageRepository;
    private final ChatRoomRepository chatRoomRepository;
    private final WritingDraftRepository writingDraftRepository;
    private final BlogPostRepository blogPostRepository;
    private final BlogSentenceRepository blogSentenceRepository;
    private final BlogSentenceRevRepository blogSentenceRevRepository;
    private final QuoteBoxRepository quoteBoxRepository;
    private final BlogCommentRepository blogCommentRepository;
    private final BlogReportRepository blogReportRepository;
    private final CircleRepository circleRepository;
    private final CircleMemberRepository circleMemberRepository;
    private final SessionInvalidator sessionInvalidator;
    private final PasswordEncoder passwordEncoder;
    private final GoogleAccountResolver googleAccountResolver;

    public AccountService(UserRepository userRepository,
                          ReadingTimerRepository timerRepository,
                          ReadingGoalChangeRepository goalChangeRepository,
                          ReadingGoalWaiverRepository goalWaiverRepository,
                          ReadingSessionRepository sessionRepository,
                          StudySessionRepository studySessionRepository,
                          StudyDailyCheckRepository studyDailyCheckRepository,
                          StudyPlanItemRepository studyPlanItemRepository,
                          StudyRecallRepository studyRecallRepository,
                          StudyNoteRepository studyNoteRepository,
                          StudyNoteImageRepository studyNoteImageRepository,
                          StudyAiUsageRepository studyAiUsageRepository,
                          FollowRepository followRepository,
                          BlockRepository blockRepository,
                          ReportRepository reportRepository,
                          BookRepository bookRepository,
                          StudyBookRepository studyBookRepository,
                          ReadingPersonalityCacheRepository personalityCacheRepository,
                          FeedbackRepository feedbackRepository,
                          EmailTokenRepository emailTokenRepository,
                          StoryRepository storyRepository,
                          StoryLikeRepository storyLikeRepository,
                          ApiTokenRepository apiTokenRepository,
                          TossLinkCodeRepository tossLinkCodeRepository,
                          ChatMessageRepository chatMessageRepository,
                          ChatRoomRepository chatRoomRepository,
                          WritingDraftRepository writingDraftRepository,
                          BlogPostRepository blogPostRepository,
                          BlogSentenceRepository blogSentenceRepository,
                          BlogSentenceRevRepository blogSentenceRevRepository,
                          QuoteBoxRepository quoteBoxRepository,
                          BlogCommentRepository blogCommentRepository,
                          BlogReportRepository blogReportRepository,
                          CircleRepository circleRepository,
                          CircleMemberRepository circleMemberRepository,
                          SessionInvalidator sessionInvalidator,
                          PasswordEncoder passwordEncoder,
                          GoogleAccountResolver googleAccountResolver) {
        this.userRepository = userRepository;
        this.timerRepository = timerRepository;
        this.goalChangeRepository = goalChangeRepository;
        this.goalWaiverRepository = goalWaiverRepository;
        this.sessionRepository = sessionRepository;
        this.studySessionRepository = studySessionRepository;
        this.studyDailyCheckRepository = studyDailyCheckRepository;
        this.studyPlanItemRepository = studyPlanItemRepository;
        this.studyRecallRepository = studyRecallRepository;
        this.studyNoteRepository = studyNoteRepository;
        this.studyNoteImageRepository = studyNoteImageRepository;
        this.studyAiUsageRepository = studyAiUsageRepository;
        this.followRepository = followRepository;
        this.blockRepository = blockRepository;
        this.reportRepository = reportRepository;
        this.bookRepository = bookRepository;
        this.studyBookRepository = studyBookRepository;
        this.personalityCacheRepository = personalityCacheRepository;
        this.feedbackRepository = feedbackRepository;
        this.emailTokenRepository = emailTokenRepository;
        this.storyRepository = storyRepository;
        this.storyLikeRepository = storyLikeRepository;
        this.apiTokenRepository = apiTokenRepository;
        this.tossLinkCodeRepository = tossLinkCodeRepository;
        this.chatMessageRepository = chatMessageRepository;
        this.chatRoomRepository = chatRoomRepository;
        this.writingDraftRepository = writingDraftRepository;
        this.blogPostRepository = blogPostRepository;
        this.blogSentenceRepository = blogSentenceRepository;
        this.blogSentenceRevRepository = blogSentenceRevRepository;
        this.quoteBoxRepository = quoteBoxRepository;
        this.blogCommentRepository = blogCommentRepository;
        this.blogReportRepository = blogReportRepository;
        this.circleRepository = circleRepository;
        this.circleMemberRepository = circleMemberRepository;
        this.sessionInvalidator = sessionInvalidator;
        this.passwordEncoder = passwordEncoder;
        this.googleAccountResolver = googleAccountResolver;
    }

    /**
     * 현재 비밀번호를 확인한 뒤 새 비밀번호로 교체하고, 그 계정의 API 토큰과 연결 코드를 지운다(앱은 다시 로그인한다).
     * 연결된 Apple 신원은 그대로 둔다 — 떼는 것은 {@link #unlinkApple}의 몫이다.
     *
     * @throws InvalidPasswordException 현재 비밀번호가 일치하지 않는 경우
     * @throws IllegalStateException    사용자가 없는 경우
     */
    public void changePassword(String email, String currentRawPassword, String newRawPassword) {
        User user = load(email);
        verifyPassword(user, currentRawPassword);
        user.changePassword(passwordEncoder.encode(newRawPassword));
        apiTokenRepository.deleteByUser(user);
        tossLinkCodeRepository.deleteByUser(user);
        userRepository.save(user);
    }

    /**
     * 아이디(공개 @핸들)를 <b>평생 1회</b> 바꾼다. 옛 아이디는 {@code previous_login_id}로 옮겨 영구히 잠긴다.
     *
     * <p><b>가드 순서가 곧 사용자 메시지의 정확성</b>이다: ① 변경권 소진(ISE) → ② 정규화·형식(IAE)
     * → ③ 현재 아이디와 동일(IAE) → ④ 두 컬럼 중복({@link LoginIdAlreadyExistsException}) → ⑤ 도메인 교체·저장.
     * ③이 ④보다 앞서야 한다 — 자기 login_id도 {@code existsByLoginId}에 걸리므로, 순서가 뒤집히면
     * 본인에게 "이미 사용 중"이라는 엉뚱한 안내가 나간다.
     *
     * <p>중복은 <b>현행 핸들과 옛 핸들 양쪽</b>을 본다. 어느 쪽에 걸렸는지는 사용자에게 구분해 알리지 않는다 —
     * "저 사람이 아이디를 바꿨구나"라는 부수 정보가 새기 때문. 경합 시 최종 방어선은 DB UNIQUE고,
     * 그때의 {@code DataIntegrityViolationException}은 컨트롤러가 같은 문구로 흡수한다.
     *
     * @throws IllegalStateException          이미 변경권을 쓴 계정(또는 login_id 미설정)
     * @throws IllegalArgumentException       형식·예약어 위반이거나 현재 아이디와 같은 경우
     * @throws LoginIdAlreadyExistsException  현행·옛 핸들 어느 쪽으로든 이미 쓰이는 아이디인 경우
     */
    public void changeLoginId(User user, String rawNewLoginId) {
        if (user.getPreviousLoginId() != null) {
            throw new IllegalStateException("login_id change already used: " + user.getEmail());
        }
        String normalized = User.normalizeLoginId(rawNewLoginId);
        if (normalized.equals(user.getLoginId())) {
            throw new IllegalArgumentException("new login_id equals current: " + normalized);
        }
        if (userRepository.isLoginIdTaken(normalized)) {
            throw new LoginIdAlreadyExistsException(normalized);
        }
        user.changeLoginId(rawNewLoginId);
        userRepository.save(user);
    }

    /**
     * 비밀번호를 확인한 뒤 계정과 연관 데이터(세션·타이머)를 모두 삭제한다.
     *
     * @throws InvalidPasswordException 비밀번호가 일치하지 않는 경우
     * @throws IllegalStateException    사용자가 없는 경우
     */
    public void deleteAccount(String email, String rawPassword) {
        User user = load(email);
        verifyPassword(user, rawPassword);
        purge(user, "password");
    }

    /**
     * 소셜(비밀번호 없는) 계정을 삭제한다. 비밀번호가 없어 비번 재인증을 못 하므로, 대신 <b>본인 공개 @핸들
     * (login_id)을 정확히 입력</b>받아 재확인한다 — 우발적·CSRF성 삭제 방어(GitHub "저장소 이름 입력" 패턴).
     * 입력 핸들은 앞뒤 공백·선행 {@code @}·대소문자만 다른 건 같은 것으로 본다. LOCAL 계정에는 쓸 수 없다 —
     * LOCAL은 반드시 비밀번호 확인 경로({@link #deleteAccount})를 거쳐야 한다.
     *
     * <p><b>아직 핸들이 없는 계정</b>(온보딩 전 소셜 가입)은 <b>이메일</b>을 확인 값으로 받는다 — @핸들만
     * 인정하면 입력할 값이 없어 화면으로 탈퇴할 방법이 사라진다(화면 안내도 같은 값을 보여준다).
     *
     * @param confirmHandle 사용자가 재확인용으로 입력한 값(본인 login_id, 핸들이 없으면 이메일과 일치해야 함)
     * @throws IllegalStateException                 사용자가 없거나, 대상이 LOCAL 계정인 경우
     * @throws AccountDeletionConfirmationException   입력값이 본인 확인 값과 일치하지 않는 경우(삭제 안 함)
     */
    public void deleteSocialAccount(String email, String confirmHandle) {
        User user = load(email);
        if (user.isLocalAccount()) {
            throw new IllegalStateException("local account must be deleted with password verification: " + email);
        }
        if (!handleMatches(user, confirmHandle)) {
            throw new AccountDeletionConfirmationException();
        }
        purge(user, "handle");
    }

    /**
     * 토스 재인증으로 신원이 확인된 계정을 삭제한다 — 미니앱(앱인토스) 탈퇴 경로.
     *
     * <p>미니앱 전용 계정은 <b>확인 수단이 둘 다 없다</b>: 비밀번호가 없어 {@link #deleteAccount}를 못 쓰고,
     * {@code login_id}가 null일 수 있어(핸들 미작성) {@link #deleteSocialAccount}의 @핸들 재입력도 성립하지
     * 않는다. 대신 컨트롤러가 <b>fresh 인가코드</b>를 토스에 물어 받은 userKey를 넘기고, 여기서 본인
     * {@code toss_user_key}와 대조한다 — 토큰을 훔친 쪽은 토스 앱 본인 인증을 통과할 수 없다.
     *
     * <p>삭제 본체는 웹이 이미 운영 중인 {@link #purge}를 그대로 쓴다(FK 순서·자식 정리를 두 번 짜지 않는다).
     * 이 메서드가 더하는 것은 확인 게이트 하나뿐이다.
     *
     * @param verifiedUserKey 토스가 방금 확인해 준 userKey(컨트롤러가 인가코드에서 얻는다)
     * @throws AccountDeletionConfirmationException userKey 불일치 또는 {@code toss_user_key} 미보유
     *                                             — <b>이때 아무것도 삭제하지 않는다</b>
     */
    public void deleteTossVerifiedAccount(User user, String verifiedUserKey) {
        // toss_user_key가 없으면 무조건 불일치다 — null끼리 같다고 보면 웹 전용 계정이 빈 키로 지워진다.
        if (user.getTossUserKey() == null || !user.getTossUserKey().equals(verifiedUserKey)) {
            throw new AccountDeletionConfirmationException();
        }
        purge(user, "toss");
    }

    /**
     * Apple 재인증으로 신원이 확인된 계정을 삭제한다 — 아이폰 앱 탈퇴 경로(v1 REQ-07). 본체는 {@link #purge} 그대로다.
     *
     * <p>게이트는 둘이고 <b>어느 쪽이든 걸리면 아무것도 지우지 않는다</b>: ① 방금 받은 sub가 본인 {@code apple_sub}와 같아야 하고
     * (null이면 무조건 불일치) ② 원 가입이 아이폰 앱이어야 한다 — 웹에서 만든 계정은 웹 설정에서 지운다. 연결 코드가 새
     * 공격자 Apple ID가 붙었어도 ②가 데이터 파괴를 막는다(공격자에겐 웹 로그인이 없다).
     *
     * @throws AccountDeletionConfirmationException sub 불일치·미보유
     * @throws WebAccountDeletionException          웹·미니앱에서 만든 계정
     */
    public void deleteAppleVerifiedAccount(User user, String verifiedSub) {
        deleteProviderVerifiedAccount(user, AuthProvider.APPLE, new VerifiedIdentity(verifiedSub, null, null));
    }

    /**
     * 제공자 재확인으로 신원이 확인된 계정을 삭제한다(REQ-83) — {@link #deleteAppleVerifiedAccount}의 2중 게이트를 제공자별로
     * 일반화했다. 컨트롤러가 이미 대조했어도 여기서 <b>한 번 더</b> 대조하고, 걸리면 아무것도 지우지 않는다.
     * <ul>
     *   <li>APPLE · KAKAO: sub가 본인 {@code apple_sub} · {@code kakao_sub}와 같고(null이면 불일치), 원 가입 경로가 그 제공자다.</li>
     *   <li>GOOGLE: 구글 판정({@link GoogleAccountResolver})이 {@code OPEN}이고 <b>그 계정의 id가 지금 사용자의 id와 같다</b> —
     *       {@code OPEN_UNPINNED}(구글이 보증하지 않는 주소) · {@code NONE} · 다른 계정을 연 {@code OPEN}은 지우지 않는다.
     *       Bearer에는 채널 열이 없어 연결 코드를 가로챈 쪽이 자기 구글 토큰을 내면 판정은 그 사람 자신의 계정을 연다 —
     *       이 id 비교가 데이터 보호의 전부다. 원 가입 경로 대조는 없다(구글 판정이 여는 계정은 GOOGLE · LOCAL · TOSS뿐).</li>
     * </ul>
     *
     * @throws AccountDeletionConfirmationException 신원 불일치 · 미보유 · 다른 계정 · 그 밖의 제공자
     * @throws WebAccountDeletionException          APPLE · KAKAO로 확인했는데 원 가입 경로가 다르다(웹 설정에서 지운다)
     */
    public void deleteProviderVerifiedAccount(User user, AuthProvider provider, VerifiedIdentity identity) {
        switch (provider) {
            case APPLE, KAKAO -> {
                String owned = provider == AuthProvider.APPLE ? user.getAppleSub() : user.getKakaoSub();
                if (owned == null || !owned.equals(identity.sub())) {
                    throw new AccountDeletionConfirmationException();
                }
                if (user.getAuthProvider() != provider) {
                    throw new WebAccountDeletionException();
                }
            }
            case GOOGLE -> {
                GoogleAccountResolver.GoogleMatch match =
                        googleAccountResolver.resolve(identity.sub(), identity.email(), identity.hd());
                if (match.kind() != GoogleAccountResolver.Kind.OPEN || !match.user().getId().equals(user.getId())) {
                    throw new AccountDeletionConfirmationException();
                }
            }
            default -> throw new AccountDeletionConfirmationException();
        }
        purge(user, provider.name().toLowerCase(Locale.ROOT));
    }

    /**
     * 웹 설정 「아이폰 앱 연결 해제」(v1 REQ-41) — 연결 코드가 샜을 때의 복구 수단이다. 그 사용자의 API 토큰 전부(앱·미니앱 —
     * 토큰에 채널 열이 없다, §3.3-14)와 연결 코드를 지운 뒤 Apple 신원을 뗀다. 다음 앱 요청은 401이다. 웹 세션은 그대로 둔다
     * (공격자가 쥔 것은 Bearer뿐이고, 지금 해제를 누른 사람은 웹에 로그인한 본인이다).
     *
     * @return 연결돼 있어서 끊었으면 true, 원래 연결이 없었으면 false(이때 아무것도 바꾸지 않는다 — 미니앱 토큰도 그대로)
     */
    public boolean unlinkApple(User user) {
        if (user.getAppleSub() == null) {
            return false;
        }
        apiTokenRepository.deleteByUser(user);
        tossLinkCodeRepository.deleteByUser(user);
        user.unlinkAppleSub();
        userRepository.save(user);
        return true;
    }

    /** 토스 연결 끊기 콜백의 처리 결과 — 컨트롤러가 로그 한 줄로 남긴다. */
    public enum TossUnlinkOutcome { PURGED, SEVERED, NOT_FOUND }

    /**
     * 토스가 알려 온 로그인 연결 끊기(연결 끊기·약관 동의 철회·토스 탈퇴)를 처리한다 — 비게임 체크리스트 82·83.
     *
     * <ul>
     *   <li>그 userKey의 계정이 없으면(이미 처리했거나 우리 계정이 없는 신원) 아무것도 바꾸지 않는다 — 재전송에도 안전.</li>
     *   <li>토스 없이 로그인할 수단이 없는 계정({@link User#canSignInWithoutToss} = false)은 회원 탈퇴와 같은
     *       {@link #purge}로 전부 지운다 — 아무도 못 들어가는 계정을 남기지 않는다.</li>
     *   <li>수단이 있는 계정은 기록을 남기고 연결만 끊는다. <b>순서</b>: 웹 세션 무효화(principal 후보가 이메일이라
     *       이메일을 바꾸기 전에) → 미니앱 토큰 → 연결·웹 로그인 코드 → 합성 주소 놓기 → 토스 신원 비우기.</li>
     * </ul>
     */
    public TossUnlinkOutcome unlinkToss(String userKey) {
        Optional<User> found = userRepository.findByTossUserKey(userKey);
        if (found.isEmpty()) {
            return TossUnlinkOutcome.NOT_FOUND;
        }
        User user = found.get();
        if (!user.canSignInWithoutToss()) {
            purge(user, "toss-unlink");
            return TossUnlinkOutcome.PURGED;
        }
        sessionInvalidator.invalidate(user, null);   // 토스 코드로 열었을 수 있는 웹 세션까지 — 이메일을 바꾸기 전에
        apiTokenRepository.deleteByUser(user);       // 모든 기기의 미니앱 토큰 — 다음 요청이 401
        tossLinkCodeRepository.deleteByUser(user);   // 아직 안 쓴 연결·웹 로그인 코드
        releaseSyntheticEmail(user, userKey);        // E7b — 이 키의 합성 주소를 쥐고 있으면 놓는다
        user.unlinkTossUserKey();
        userRepository.save(user);
        return TossUnlinkOutcome.SEVERED;
    }

    /**
     * 정책 ②({@link OAuthUserProvisioningService})가 이메일을 이 토스 키의 합성 주소({@code toss-{userKey}@…})로 비켜 둔
     * 미인증 계정이면, 연결을 끊을 때 그 주소를 {@code -{id}} 꼴로 옮긴다. 안 그러면 같은 토스 사용자가 새로 가입할 때
     * 가입 쪽 이메일 결정이 같은 합성 주소로 폴백해 {@code uk_users_email} 위반(500)이 나고, 그 뒤로 영영 가입하지 못한다.
     * 미인증만 본다 — {@link User#reassignEmailToSynthetic}이 인증된 이메일을 거부하고, 합성 주소는 원래 인증될 수 없다.
     */
    private void releaseSyntheticEmail(User user, String userKey) {
        String synthetic = TossUserProvisioningService.syntheticEmail(userKey);
        if (!user.isEmailVerified() && synthetic.equals(user.getEmail())) {
            user.reassignEmailToSynthetic(resolveFreeSyntheticEmail(user, synthetic)); // 자기가 쥔 주소라 늘 -{id}가 나온다
        }
    }

    /**
     * 입력값을 정규화(앞뒤 공백 제거·선행 {@code @} 제거·대소문자 무시)해 본인 확인 값과 같은지 본다.
     * 확인 값은 <b>@핸들(login_id)</b>이되, 아직 핸들이 없으면(온보딩 전 소셜 계정) <b>이메일</b>이다 —
     * 핸들에만 매달리면 그 계정은 입력할 값이 없어 탈퇴 자체가 불가능해진다. 입력이 null이면 불일치.
     */
    private boolean handleMatches(User user, String confirmHandle) {
        String actual = user.getLoginId() != null ? user.getLoginId() : user.getEmail();
        if (actual == null || confirmHandle == null) {
            return false;
        }
        String typed = confirmHandle.strip();
        if (typed.startsWith("@")) {
            typed = typed.substring(1);
        }
        return actual.equalsIgnoreCase(typed);
    }

    /**
     * 연관 데이터까지 FK 순서로 제거: 세션(N) → 타이머(1:1) → 목표 변경 이력(N) → 용서권(N) → 팔로우(양방향) → 차단(양방향)
     * → 신고(양방향) → 여백 글(N) → 책(N) → 책BTI 캐시(1) → … → 유저 → 로그인 세션.
     * <p>모두 users를 FK 참조하므로 유저 삭제 전에 정리한다. 책은 {@code reading_session.book_id}가
     * book을 FK 참조하므로 <b>세션 이후</b>에 지운다(세션이 책을 가리키는 채로 책을 지우면 위반).
     * 여백 글도 같은 이유로 <b>책보다 앞</b>에 지운다({@code story.book_id}가 book을 참조).
     *
     * <p><b>여기서 하나라도 빠지면 그 자식을 가진 사용자는 탈퇴 자체가 실패한다</b> — 모든 FK가
     * {@code NO ACTION}(cascade 없음)이라 DB가 대신 지워 주지 않는다. 목록이 다시 벌어지지 않도록
     * {@code FlywayMigrationTest#everyTableWithForeignKeyToUsersIsClearedByPurge}가 <b>실제 마이그레이션
     * 스키마의 FK 집합</b>과 이 목록을 양방향으로 대조한다 — 메인 스위트(Hibernate 생성 스키마)는 JPA에
     * 매핑되지 않은 테이블을 아예 못 보기 때문에 거기선 잡히지 않는다.
     *
     * <p>마지막의 세션 정리는 FK와 무관하다 — {@code SPRING_SESSION}은 users를 참조하지 않아 제약 위반이
     * 나지 않고, 대신 <b>지워진 계정의 인증 세션이 그대로 살아남는다</b>.
     *
     * <p>끝에 커밋 뒤 탈퇴 줄 한 줄(REQ-615).
     */
    private void purge(User user, String via) {
        sessionRepository.deleteByUser(user);
        studySessionRepository.deleteByUser(user);  // FK: study_session.user_id → users (공부 측정 원장)
        studyDailyCheckRepository.deleteByUser(user); // FK: study_daily_check.user_id → users (공부 일정 판정)
        // FK: study_plan_item.user_id → users (공부 일정 원장). study_book보다 **앞**이다 —
        // study_plan_item.book_id가 study_book을 참조하므로 책을 먼저 지우면 제약 위반이 난다(book↔story와 같은 이유).
        studyPlanItemRepository.deleteByUser(user);
        // FK: study_recall.user_id → users. study_book보다 앞이다 — recall.book_id가 study_book을 참조한다.
        studyRecallRepository.deleteByUser(user);
        // FK: study_note.user_id → users. 역시 study_book보다 앞 — note.book_id는 **NOT NULL**이라
        // 풀 수도 없다(책을 먼저 지우면 그 책에 필기를 건 사람은 탈퇴 자체가 제약 위반으로 실패한다).
        studyNoteRepository.deleteByUser(user);
        // FK: study_note_image.user_id → users — 벌크(바이트를 읽지 않는다). 필기와는 FK가 없어 순서는 users 앞이면 된다
        studyNoteImageRepository.deleteByUser(user);
        studyAiUsageRepository.deleteByUser(user); // FK: study_ai_usage.user_id → users (AI 하루 상한 카운터)
        timerRepository.deleteByUser(user);
        goalChangeRepository.deleteByUser(user);   // FK: reading_goal_change.user_id → users (유저 삭제 전 정리)
        goalWaiverRepository.deleteByUser(user);   // FK: reading_goal_waiver.user_id → users (리워드 광고 용서 기록)
        followRepository.deleteByFollower(user);
        followRepository.deleteByFollowee(user);
        blockRepository.deleteByBlocker(user);
        blockRepository.deleteByBlocked(user);
        reportRepository.deleteByReporter(user);
        reportRepository.deleteByReported(user);
        // 맞팔 DM(V95): 메시지 → 방 순서. 상대가 보낸 메시지도 방 FK로 방 삭제를 막으므로 방 기준으로 지운다.
        // 상대 쪽에서도 방이 통째로 사라진다(반쪽 방을 남기지 않는다).
        chatMessageRepository.deleteByRoomMember(user);
        chatRoomRepository.deleteByMember(user);
        storyLikeRepository.deleteByUser(user);         // 내가 남에게 누른 좋아요 (story_like.user_id FK)
        storyLikeRepository.deleteByStoryUser(user);    // 내 글에 달린 남의 좋아요 — 내 글보다 앞
        // 인용 박스(FK 없음 — 안 지우면 고아): 내 글 · 내 쪽지가 가진 것. 하위 질의가 주인을 찾게 글 · 쪽지보다 앞이다(REQ-204)
        quoteBoxRepository.deleteOwnedBy(user);
        quoteBoxRepository.detachSourceUser(user.getId()); // 남의 박스의 원 글쓴이 참조 → 「탈퇴한 사용자」(REQ-209)
        blogCommentRepository.deleteByUser(user);      // 내가 단 댓글 — 남의 글에 단 것 포함(blog_comment.user_id FK · REQ-257)
        blogCommentRepository.deleteByPostUser(user);  // 내 글에 달린 남의 댓글 — blog_comment.post_id FK라 글보다 앞
        blogSentenceRevRepository.deleteBySentencePostUser(user); // blog_post.user_id FK — 유저보다 앞 · 문장 · 판이 글보다 앞
        blogSentenceRepository.deleteByPostUser(user);
        blogPostRepository.deleteByUser(user);
        circleMemberRepository.deleteByUser(user);     // 모임 회원 줄(circle_member.user_id FK · 모임 설계 REQ-11)
        circleRepository.clearHost(user);              // 진행자였던 모임은 진행자 없이 남는다(circle.host_user_id FK)
        storyRepository.deleteByUser(user);            // 내가 여백에 남긴 글 — story.book_id 때문에 책보다 앞
        writingDraftRepository.deleteByUser(user);     // 앱 글 원장 — writing_draft.book_id·user_id FK 때문에 책·유저보다 앞
        bookRepository.deleteByUser(user);
        studyBookRepository.deleteByUser(user);  // FK: study_book.user_id → users (공부 서재 — book과 별개 테이블)
        personalityCacheRepository.deleteByUser(user);       // 책BTI 캐시도 user_id FK 참조 → 유저 전에 정리
        feedbackRepository.deleteByAuthor(user);             // 문의도 author_id FK 참조 → 유저 전에 정리
        emailTokenRepository.deleteByUser(user);             // 이메일 토큰도 user_id FK 참조 → 유저 전에 정리
        apiTokenRepository.deleteByUser(user);                // 미니앱 Bearer 토큰(api_token.user_id FK)
        tossLinkCodeRepository.deleteByUser(user);            // 토스 연결 코드(toss_link_code.user_id FK)
        // 블로그 신고는 맨 끝 · 내 users 행을 배타 잠금한 뒤 — 신고 저장(BlogReportService.report)은 대상 글쓴이 행을 공유 잠금으로 읽는다.
        // 그래서 겹친 신고는 커밋된 뒤 아래 비우기가 보거나, 이 커밋 뒤 행이 없어 404다(앞의 표들과의 순서는 예전 users 삭제 자리 그대로)
        userRepository.lockById(user.getId());
        blogReportRepository.deleteByReporter(user);           // 내가 한 블로그 신고(blog_report.reporter_id FK · 처리방침 5절)
        blogReportRepository.clearTargetUser(user.getId());    // 남이 내 글 · 댓글을 신고한 행은 남기고 대상 글쓴이 id만 비운다(FK 없음)
        userRepository.delete(user);
        // 세션은 users를 FK 참조하지 않아 계정을 지워도 남는다 — 그대로 두면 계정 없는 principal이
        // 인증된 채 떠다닌다(운영 실측: 계정 하나 삭제에 616건 잔존). 남길 창이 없으므로 전부 끊는다.
        sessionInvalidator.invalidate(user, null);
        logPurged(user.getId(), via);
    }

    /** 탈퇴 한 줄(REQ-615) — 커밋된 뒤에만 남긴다(롤백된 탈퇴를 「지웠다」로 적지 않는다). 이메일 · 핸들은 싣지 않는다(처리방침 2절). */
    private static void logPurged(Long userId, String via) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            log.info("account purged userId={} via={}", userId, via);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                log.info("account purged userId={} via={}", userId, via);
            }
        });
    }

    /**
     * pre-hijacking 차단(이메일 인프라 1단계 PR-B) — 같은 이메일로 OAuth가 들어왔을 때, 그 이메일을 미검증으로
     * 선점한 LOCAL 계정을 폐기한다. 미검증 = 이메일 소유 미증명이라 폐기가 안전하고, provider(Google)가 소유를
     * 보증한 OAuth가 그 이메일의 진짜 주인이다(N-053). FK 자식까지 {@link #purge}로 정리한다(가입 직후라 거의 비어 있음).
     *
     * <p><b>flush 필수</b>: 호출 직후 같은 이메일로 OAuth 사용자를 새로 INSERT하므로, 삭제를 먼저 DB에 반영하지
     * 않으면 Hibernate 액션 큐가 INSERT를 DELETE보다 먼저 실행해 {@code uk_users_email} 유니크 제약을 위반한다.
     * 그래서 폐기 후 즉시 flush해 같은 트랜잭션 안에서 삭제→삽입 순서를 강제한다.
     */
    public void purgeUnverifiedLocalAccount(User user) {
        purge(user, "google-prehijack");
        userRepository.flush();
    }

    /**
     * pre-hijacking 차단 정책 ② — 같은 이메일로 구글이 들어왔을 때, 그 이메일을 <b>토스를 연결한 미검증</b> 계정
     * (TOSS 가입이든 웹 LOCAL 가입 후 연결이든 — {@code toss_user_key}가 있으면 전부)이 쓰고
     * 있으면 그 계정을 폐기하지 않고 <b>이메일만</b> 합성 주소로 비켜 놓는다({@code purgeUnverifiedLocalAccount}의
     * 거울 — 토스는 이메일 소유를 보증하지 않지만 그 사용자의 기록은 진짜다). 호출부는
     * {@link OAuthUserProvisioningService#provision}뿐이다.
     *
     * <p><b>순서가 보안 그 자체다</b>: ① 세션 무효화 → ② 이메일 변경 → ③ flush.
     * {@link SessionInvalidator}는 principal 후보로 {@code user.getEmail()}을 읽으므로, 이메일을 먼저 바꾸면
     * 합성 주소로 세션을 찾아 <b>0건</b>이 된다. 그러면 피해자 이메일을 principal로 가진 옛 미니앱 세션이 살아남고,
     * {@code CurrentUserService}의 {@code findByEmail} 폴백이 그 principal을 <b>새로 만들어진 구글 계정</b>으로
     * 해석해 선점자가 피해자 계정에 그대로 들어간다(30일 세션). 남길 창은 없다(본인 흐름이 아니다) → {@code null}.
     *
     * <p><b>옛 이메일 토큰 폐기</b>: 재배정 전에 발급된 VERIFICATION 토큰이 남아 있으면 그 링크 클릭이
     * {@code EmailVerificationService#verify}에서 이메일 일치 확인 없이 {@code verifyEmail()}을 불러
     * <b>합성 주소가 검증됨</b>이 된다 — 그러면 라우팅 불가 주소가 마케팅 넛지 발송 대상에 들어간다.
     *
     * <p><b>flush 필수</b>: 호출 직후 같은 이메일로 구글 사용자를 INSERT하므로 {@code uk_users_email}을 먼저 비워야
     * 한다(폐기 경로와 같은 함정).
     *
     * <p><b>합성 주소 충돌 폴백</b>: {@link TossUserProvisioningService#syntheticEmail}은 userKey에서
     * {@code [^a-z0-9]}를 지우므로 서로 다른 userKey가 같은 주소로 접힐 수 있다. 그 주소를 이미 쓰는 계정이 있으면
     * {@code -{id}}를 붙여 피한다(id는 유일) — 안 하면 유니크 위반으로 <b>피해자의 구글 로그인이 영구 500</b>이 된다.
     */
    public void reassignUnverifiedTossEmail(User user, String syntheticEmail) {
        sessionInvalidator.invalidate(user, null); // ① 반드시 이메일 변경 전 — 옛 principal(이메일)로 찾는다
        emailTokenRepository.deleteByUser(user);   // ② 옛 VERIFICATION 토큰 폐기 — 아래 JavaDoc 참조
        user.reassignEmailToSynthetic(resolveFreeSyntheticEmail(user, syntheticEmail));
        userRepository.saveAndFlush(user);
    }

    private String resolveFreeSyntheticEmail(User user, String syntheticEmail) {
        if (!userRepository.existsByEmail(syntheticEmail)) {
            return syntheticEmail;
        }
        int at = syntheticEmail.indexOf('@');
        return syntheticEmail.substring(0, at) + "-" + user.getId() + syntheticEmail.substring(at);
    }

    private User load(String email) {
        return userRepository.findByEmail(email)
                .orElseThrow(() -> new IllegalStateException("user not found: " + email));
    }

    private void verifyPassword(User user, String rawPassword) {
        if (rawPassword == null || !passwordEncoder.matches(rawPassword, user.getPasswordHash())) {
            throw new InvalidPasswordException();
        }
    }
}
