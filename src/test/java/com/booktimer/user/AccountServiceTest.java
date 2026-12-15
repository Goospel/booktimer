package com.booktimer.user;

import com.booktimer.block.BlockRepository;
import com.booktimer.book.BookRepository;
import com.booktimer.feedback.FeedbackRepository;
import com.booktimer.follow.FollowRepository;
import com.booktimer.personality.ReadingPersonalityCacheRepository;
import com.booktimer.report.ReportRepository;
import com.booktimer.session.ReadingSessionRepository;
import com.booktimer.story.StoryRepository;
import com.booktimer.timer.ReadingGoalChangeRepository;
import com.booktimer.timer.ReadingTimerRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * AccountService 단위 테스트 (Mockito — DB/컨텍스트 무관).
 *
 * <p>계정 보안 유스케이스: 현재 비밀번호 검증을 전제로 한 <b>비밀번호 변경</b>과 <b>회원 탈퇴</b>.
 * 비밀번호 검증은 {@link PasswordEncoder#matches}로, 새 비밀번호 해싱은 {@code encode}로 위임한다.
 * 탈퇴는 FK 순서상 세션 → 타이머 → 유저 순으로 지운다(연관 cascade 없음).
 */
@ExtendWith({MockitoExtension.class, OutputCaptureExtension.class})
class AccountServiceTest {

    private static final String EMAIL = "reader@booktimer.com";
    private static final String STORED_HASH = "$2a$10$STORED";

    @Mock
    private UserRepository userRepository;
    @Mock
    private ReadingTimerRepository timerRepository;
    @Mock
    private ReadingGoalChangeRepository goalChangeRepository;
    @Mock
    private com.booktimer.session.ReadingGoalWaiverRepository goalWaiverRepository;
    @Mock
    private ReadingSessionRepository sessionRepository;
    @Mock
    private com.booktimer.session.StudySessionRepository studySessionRepository;
    @Mock
    private com.booktimer.session.StudyDailyCheckRepository studyDailyCheckRepository;
    @Mock
    private com.booktimer.study.StudyPlanItemRepository studyPlanItemRepository;
    @Mock
    private com.booktimer.study.StudyRecallRepository studyRecallRepository;
    @Mock
    private com.booktimer.study.StudyNoteRepository studyNoteRepository;
    @Mock
    private com.booktimer.study.StudyNoteImageRepository studyNoteImageRepository;
    @Mock
    private com.booktimer.study.StudyAiUsageRepository studyAiUsageRepository;
    @Mock
    private FollowRepository followRepository;
    @Mock
    private BlockRepository blockRepository;
    @Mock
    private ReportRepository reportRepository;
    @Mock
    private BookRepository bookRepository;
    @Mock
    private com.booktimer.book.StudyBookRepository studyBookRepository;
    @Mock
    private ReadingPersonalityCacheRepository personalityCacheRepository;
    @Mock
    private FeedbackRepository feedbackRepository;
    @Mock
    private com.booktimer.email.EmailTokenRepository emailTokenRepository;
    @Mock
    private StoryRepository storyRepository;
    @Mock
    private com.booktimer.story.StoryLikeRepository storyLikeRepository;
    @Mock
    private com.booktimer.auth.ApiTokenRepository apiTokenRepository;
    @Mock
    private TossLinkCodeRepository tossLinkCodeRepository;
    @Mock
    private com.booktimer.chat.ChatMessageRepository chatMessageRepository;
    @Mock
    private com.booktimer.chat.ChatRoomRepository chatRoomRepository;
    @Mock
    private com.booktimer.writing.WritingDraftRepository writingDraftRepository;
    @Mock
    private com.booktimer.blog.BlogPostRepository blogPostRepository;
    @Mock
    private com.booktimer.blog.BlogSentenceRepository blogSentenceRepository;
    @Mock
    private com.booktimer.blog.BlogSentenceRevRepository blogSentenceRevRepository;
    @Mock
    private com.booktimer.blog.QuoteBoxRepository quoteBoxRepository;
    @Mock
    private com.booktimer.blog.BlogCommentRepository blogCommentRepository;
    @Mock
    private com.booktimer.blog.BlogReportRepository blogReportRepository;
    @Mock
    private com.booktimer.circle.CircleRepository circleRepository;
    @Mock
    private com.booktimer.circle.CircleMemberRepository circleMemberRepository;
    @Mock
    private com.booktimer.security.SessionInvalidator sessionInvalidator;
    @Mock
    private PasswordEncoder passwordEncoder;

    @InjectMocks
    private AccountService service;

    private User userWithHash() {
        return User.of(EMAIL, STORED_HASH, "책벌레", "Asia/Seoul", Role.USER);
    }

    // --- 비밀번호 변경 ---

    @Test
    @DisplayName("changePassword: 현재 비밀번호가 맞으면 새 비밀번호를 해싱해 교체·저장한다")
    void changePassword_correctCurrent_encodesAndSaves() {
        User user = userWithHash();
        when(userRepository.findByEmail(EMAIL)).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("curRaw", STORED_HASH)).thenReturn(true);
        when(passwordEncoder.encode("newRaw1234")).thenReturn("$2a$10$NEW");

        service.changePassword(EMAIL, "curRaw", "newRaw1234");

        verify(passwordEncoder).encode("newRaw1234");
        ArgumentCaptor<User> captor = ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(captor.capture());
        assertThat(captor.getValue().getPasswordHash()).isEqualTo("$2a$10$NEW");
    }

    @Test
    @DisplayName("changePassword: 현재 비밀번호가 틀리면 예외, 해싱·저장 없음")
    void changePassword_wrongCurrent_throwsAndDoesNotSave() {
        User user = userWithHash();
        when(userRepository.findByEmail(EMAIL)).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("badRaw", STORED_HASH)).thenReturn(false);

        assertThatThrownBy(() -> service.changePassword(EMAIL, "badRaw", "newRaw1234"))
                .isInstanceOf(InvalidPasswordException.class);

        verify(passwordEncoder, never()).encode(any());
        verify(userRepository, never()).save(any());
        assertThat(user.getPasswordHash()).isEqualTo(STORED_HASH); // 변경 안 됨
    }

    // --- 회원 탈퇴 ---

    @Test
    @DisplayName("deleteAccount: 비밀번호가 맞으면 세션→타이머→유저 순으로 삭제한다")
    void deleteAccount_correctPassword_deletesInFkOrder() {
        User user = userWithHash();
        when(userRepository.findByEmail(EMAIL)).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("pw", STORED_HASH)).thenReturn(true);

        service.deleteAccount(EMAIL, "pw");

        var ordered = inOrder(sessionRepository, studySessionRepository, studyDailyCheckRepository, studyPlanItemRepository, studyRecallRepository, studyNoteRepository, studyNoteImageRepository, studyAiUsageRepository, timerRepository, goalChangeRepository, goalWaiverRepository, followRepository, blockRepository, reportRepository, blogReportRepository, chatMessageRepository, chatRoomRepository, storyLikeRepository, quoteBoxRepository, blogCommentRepository, blogSentenceRevRepository, blogSentenceRepository, blogPostRepository, storyRepository, writingDraftRepository, bookRepository, studyBookRepository, personalityCacheRepository, feedbackRepository, emailTokenRepository, apiTokenRepository, tossLinkCodeRepository, userRepository);
        ordered.verify(sessionRepository).deleteByUser(user); // book FK 참조하는 세션 먼저
        // 공부 원장도 users를 FK 참조한다 — 빠지면 그 기록을 가진 사람의 탈퇴가 통째로 실패한다(T-168 계열).
        ordered.verify(studySessionRepository).deleteByUser(user);
        // 공부 일정 판정도 같은 부류의 별도 테이블이다(V80) — 세션과 함께 지워야 한다.
        ordered.verify(studyDailyCheckRepository).deleteByUser(user);
        // 공부 일정 원장(V83)은 book_id로 study_book도 참조한다 — 그래서 **책보다 앞**이어야 한다(story↔book과 같다).
        ordered.verify(studyPlanItemRepository).deleteByUser(user);
        // 백지복습(V85)도 book_id로 study_book을 참조한다 — 일정과 같은 이유로 책보다 앞이다.
        ordered.verify(studyRecallRepository).deleteByUser(user);
        // 공부 필기(V89)도 책보다 앞이다 — 게다가 note.book_id는 **NOT NULL**이라 풀 수도 없다
        // (책을 먼저 지우면 그 책에 필기를 건 사람은 탈퇴 자체가 제약 위반으로 실패한다).
        ordered.verify(studyNoteRepository).deleteByUser(user);
        ordered.verify(studyNoteImageRepository).deleteByUser(user); // 필기 사진(V99)도 users FK다 — 벌크 삭제
        ordered.verify(studyAiUsageRepository).deleteByUser(user); // AI 상한 카운터도 users FK다
        ordered.verify(timerRepository).deleteByUser(user);
        ordered.verify(goalChangeRepository).deleteByUser(user);   // FK: 목표 변경 이력도 유저 전에 정리
        ordered.verify(goalWaiverRepository).deleteByUser(user);   // FK: 용서권도 유저 전에 정리
        ordered.verify(followRepository).deleteByFollower(user);   // FK: 유저 삭제 전에 관계 정리
        ordered.verify(followRepository).deleteByFollowee(user);
        ordered.verify(blockRepository).deleteByBlocker(user);     // FK: 유저 삭제 전에 차단 관계 정리
        ordered.verify(blockRepository).deleteByBlocked(user);
        ordered.verify(reportRepository).deleteByReporter(user);   // FK: 유저 삭제 전에 신고 관계 정리
        ordered.verify(reportRepository).deleteByReported(user);
        ordered.verify(chatMessageRepository).deleteByRoomMember(user); // FK: 메시지가 방을 참조한다 — 방보다 앞
        ordered.verify(chatRoomRepository).deleteByMember(user);
        ordered.verify(storyLikeRepository).deleteByUser(user);        // FK: 내가 남에게 누른 좋아요
        ordered.verify(storyLikeRepository).deleteByStoryUser(user);   // FK: 내 글에 달린 좋아요 — 글보다 앞
        ordered.verify(quoteBoxRepository).deleteOwnedBy(user);        // 인용 박스(FK 없음): 하위 질의가 내 글 · 쪽지를 찾게 그보다 앞(REQ-204)
        ordered.verify(quoteBoxRepository).detachSourceUser(user.getId()); // 남의 박스의 원 글쓴이 참조(REQ-209)
        ordered.verify(blogCommentRepository).deleteByUser(user);      // FK: 내가 단 댓글(남의 글에 단 것 포함 — REQ-257)
        ordered.verify(blogCommentRepository).deleteByPostUser(user);  // FK: 내 글에 달린 남의 댓글 — 글보다 앞
        ordered.verify(blogSentenceRevRepository).deleteBySentencePostUser(user); // FK: 블로그 판 → 문장 → 글(REQ-204)
        ordered.verify(blogSentenceRepository).deleteByPostUser(user);
        ordered.verify(blogPostRepository).deleteByUser(user);
        ordered.verify(storyRepository).deleteByUser(user);         // FK: 여백의 글은 book 참조라 책보다 앞
        ordered.verify(writingDraftRepository).deleteByUser(user); // FK: 앱 글 원장은 book·users 참조라 책보다 앞(REQ-14)
        ordered.verify(bookRepository).deleteByUser(user);    // FK: 유저 삭제 전에 책 정리(세션·스토리 이후)
        ordered.verify(studyBookRepository).deleteByUser(user); // FK: 공부 서재도 유저 전에 정리(book과 별개 테이블)
        ordered.verify(personalityCacheRepository).deleteByUser(user); // FK: 책BTI 캐시도 유저 전에 정리
        ordered.verify(feedbackRepository).deleteByAuthor(user);  // FK: 문의도 유저 전에 정리
        ordered.verify(emailTokenRepository).deleteByUser(user);  // FK: 이메일 토큰도 유저 전에 정리
        // 블로그 신고는 내 users 행을 잠근 뒤 — 신고 저장과 같은 잠금 순서(users → blog_report)라 겹친 신고가 끝난 뒤 비운다
        ordered.verify(userRepository).lockById(user.getId());
        ordered.verify(blogReportRepository).deleteByReporter(user);           // FK: 내가 한 블로그 신고(REQ-257 · B2b)
        ordered.verify(blogReportRepository).clearTargetUser(user.getId());    // 남이 내 글을 신고한 행 — 대상 글쓴이 id만 비운다
        ordered.verify(userRepository).delete(user);
    }

    @Test
    @DisplayName("deleteAccount: 비밀번호가 틀리면 예외, 아무것도 삭제하지 않는다")
    void deleteAccount_wrongPassword_throwsAndDeletesNothing() {
        User user = userWithHash();
        when(userRepository.findByEmail(EMAIL)).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("bad", STORED_HASH)).thenReturn(false);

        assertThatThrownBy(() -> service.deleteAccount(EMAIL, "bad"))
                .isInstanceOf(InvalidPasswordException.class);

        verify(sessionRepository, never()).deleteByUser(any());
        verify(timerRepository, never()).deleteByUser(any());
        verify(userRepository, never()).delete(any());
    }

    // --- 소셜 계정 탈퇴 (비밀번호 없음) ---

    private User socialWithHandle() {
        User social = User.ofOAuth(EMAIL, "구글러", "Asia/Seoul", Role.USER, AuthProvider.GOOGLE);
        social.assignLoginId("googler");
        return social;
    }

    @Test
    @DisplayName("deleteSocialAccount: @핸들이 일치하면 비번 확인 없이 세션→타이머→유저 순으로 삭제")
    void deleteSocialAccount_handleMatches_deletesInFkOrder() {
        User social = socialWithHandle();
        when(userRepository.findByEmail(EMAIL)).thenReturn(Optional.of(social));

        service.deleteSocialAccount(EMAIL, "googler");

        var ordered = inOrder(sessionRepository, timerRepository, goalChangeRepository, goalWaiverRepository, followRepository, blockRepository, reportRepository, bookRepository, personalityCacheRepository, feedbackRepository, emailTokenRepository, apiTokenRepository, tossLinkCodeRepository, userRepository);
        ordered.verify(sessionRepository).deleteByUser(social);
        ordered.verify(timerRepository).deleteByUser(social);
        ordered.verify(goalChangeRepository).deleteByUser(social);   // FK: 목표 변경 이력도 유저 전에 정리
        ordered.verify(goalWaiverRepository).deleteByUser(social);   // FK: 용서권도 유저 전에 정리
        ordered.verify(followRepository).deleteByFollower(social);
        ordered.verify(followRepository).deleteByFollowee(social);
        ordered.verify(blockRepository).deleteByBlocker(social);
        ordered.verify(blockRepository).deleteByBlocked(social);
        ordered.verify(reportRepository).deleteByReporter(social);
        ordered.verify(reportRepository).deleteByReported(social);
        ordered.verify(bookRepository).deleteByUser(social);
        ordered.verify(personalityCacheRepository).deleteByUser(social); // FK: 책BTI 캐시도 유저 전에 정리
        ordered.verify(feedbackRepository).deleteByAuthor(social);  // FK: 문의도 유저 전에 정리
        ordered.verify(emailTokenRepository).deleteByUser(social);  // FK: 이메일 토큰도 유저 전에 정리
        ordered.verify(userRepository).delete(social);
        verify(passwordEncoder, never()).matches(any(), any());
    }

    @Test
    @DisplayName("deleteSocialAccount: 입력한 핸들이 @접두·대소문자만 달라도 일치로 보고 삭제")
    void deleteSocialAccount_handleLenientMatch_deletes() {
        User social = socialWithHandle();
        when(userRepository.findByEmail(EMAIL)).thenReturn(Optional.of(social));

        service.deleteSocialAccount(EMAIL, "  @GoogLer "); // 앞뒤 공백·@접두·대문자 정규화 후 일치

        verify(userRepository).delete(social);
    }

    @Test
    @DisplayName("deleteSocialAccount: @핸들이 일치하지 않으면 확인 예외, 아무것도 삭제하지 않는다")
    void deleteSocialAccount_handleMismatch_throwsAndDeletesNothing() {
        User social = socialWithHandle();
        when(userRepository.findByEmail(EMAIL)).thenReturn(Optional.of(social));

        assertThatThrownBy(() -> service.deleteSocialAccount(EMAIL, "wrong"))
                .isInstanceOf(AccountDeletionConfirmationException.class);

        verify(sessionRepository, never()).deleteByUser(any());
        verify(userRepository, never()).delete(any());
    }

    @Test
    @DisplayName("deleteSocialAccount: LOCAL 계정엔 쓸 수 없다 — 예외, 삭제 없음 (비번 경로 강제)")
    void deleteSocialAccount_localAccount_throwsAndDeletesNothing() {
        User local = userWithHash(); // LOCAL
        when(userRepository.findByEmail(EMAIL)).thenReturn(Optional.of(local));

        assertThatThrownBy(() -> service.deleteSocialAccount(EMAIL, "anything"))
                .isInstanceOf(IllegalStateException.class);

        verify(sessionRepository, never()).deleteByUser(any());
        verify(timerRepository, never()).deleteByUser(any());
        verify(userRepository, never()).delete(any());
    }

    // --- 미니앱 탈퇴 (토스 재인증으로 신원 확인) ---
    //
    // 미니앱 전용 계정은 비밀번호도 없고 login_id도 null일 수 있어(핸들 미작성) 위 두 경로의 확인 수단이
    // 둘 다 성립하지 않는다. 대신 컨트롤러가 fresh 인가코드를 토스에 물어 얻은 userKey를 넘기고,
    // 이 게이트가 본인 toss_user_key와 대조한다. **급소는 "불일치면 아무것도 지우지 않는다"**다 —
    // 탈퇴는 되돌릴 수 없어서, 게이트가 새면 남의 계정이 사라진다.

    private User tossUser(String userKey) {
        User toss = User.ofOAuth(EMAIL, "토스유저", "Asia/Seoul", Role.USER, AuthProvider.TOSS);
        toss.linkTossUserKey(userKey);
        return toss;
    }

    @Test
    @DisplayName("deleteTossVerifiedAccount: userKey가 일치하면 세션→…→유저 순으로 삭제한다")
    void deleteTossVerifiedAccount_match_deletesInFkOrder() {
        User toss = tossUser("uk-mine");

        service.deleteTossVerifiedAccount(toss, "uk-mine");

        var ordered = inOrder(sessionRepository, timerRepository, goalChangeRepository, goalWaiverRepository,
                followRepository, blockRepository, reportRepository, storyLikeRepository, storyRepository,
                bookRepository, personalityCacheRepository, feedbackRepository, emailTokenRepository,
                apiTokenRepository, tossLinkCodeRepository, userRepository);
        ordered.verify(sessionRepository).deleteByUser(toss);
        ordered.verify(timerRepository).deleteByUser(toss);
        ordered.verify(storyLikeRepository).deleteByStoryUser(toss);   // FK: 좋아요가 글보다 앞
        ordered.verify(storyRepository).deleteByUser(toss);
        ordered.verify(bookRepository).deleteByUser(toss);
        // 미니앱 Bearer 토큰까지 지워야 탈퇴 즉시 그 토큰이 죽는다(계정만 지우면 토큰이 유령으로 남는다).
        ordered.verify(apiTokenRepository).deleteByUser(toss);
        ordered.verify(userRepository).delete(toss);
        verify(passwordEncoder, never()).matches(any(), any()); // 비밀번호가 없는 계정이다
    }

    @Test
    @DisplayName("deleteTossVerifiedAccount: userKey가 다르면 확인 예외, 아무것도 삭제하지 않는다")
    void deleteTossVerifiedAccount_mismatch_throwsAndDeletesNothing() {
        User toss = tossUser("uk-mine");

        assertThatThrownBy(() -> service.deleteTossVerifiedAccount(toss, "uk-someone-else"))
                .isInstanceOf(AccountDeletionConfirmationException.class);

        verify(sessionRepository, never()).deleteByUser(any());
        verify(bookRepository, never()).deleteByUser(any());
        verify(apiTokenRepository, never()).deleteByUser(any());
        verify(userRepository, never()).delete(any());
    }

    @Test
    @DisplayName("deleteTossVerifiedAccount: toss_user_key 없는 계정은 예외, 삭제 없음 (null == null 통과 금지)")
    void deleteTossVerifiedAccount_noTossUserKey_throwsAndDeletesNothing() {
        User webOnly = userWithHash(); // toss_user_key = null

        assertThatThrownBy(() -> service.deleteTossVerifiedAccount(webOnly, null))
                .isInstanceOf(AccountDeletionConfirmationException.class);

        verify(sessionRepository, never()).deleteByUser(any());
        verify(userRepository, never()).delete(any());
    }

    // --- 아이디 평생 1회 변경 (previous_login_id로 옛 핸들 잠금) ---

    private User userWithHandle(String loginId) {
        User user = userWithHash();
        user.assignLoginId(loginId);
        return user;
    }

    @Test
    @DisplayName("changeLoginId: 성공하면 새 아이디로 바뀌고 옛 아이디가 previous로 남은 채 저장된다")
    void changeLoginId_success_savesTransition() {
        User user = userWithHandle("oldhandle");
        when(userRepository.isLoginIdTaken("newhandle")).thenReturn(false);

        service.changeLoginId(user, "NewHandle"); // 정규화도 함께 확인

        assertThat(user.getLoginId()).isEqualTo("newhandle");
        assertThat(user.getPreviousLoginId()).isEqualTo("oldhandle");
        verify(userRepository).save(user);
    }

    /**
     * 점유 판정 자체는 {@link UserRepository#isLoginIdTaken}가 한 곳에서 한다 — 현행 핸들이든 남이 버린 옛
     * 핸들이든 서비스는 그 한 답만 본다. 그래서 "어느 컬럼에 걸렸나"는 mock으로 구분할 수 없고, 두 컬럼을
     * 모두 보는지는 실제 스키마 테스트가 못 박는다(LoginIdReservationIntegrationTest ·
     * SettingsControllerTest#changeLoginId_takenPreviousHandle_flashError).
     */
    @Test
    @DisplayName("changeLoginId: 이미 점유된 아이디면 LoginIdAlreadyExistsException — 저장하지 않는다")
    void changeLoginId_taken_throws() {
        User user = userWithHandle("oldhandle");
        when(userRepository.isLoginIdTaken("taken")).thenReturn(true);

        assertThatThrownBy(() -> service.changeLoginId(user, "taken"))
                .isInstanceOf(LoginIdAlreadyExistsException.class);

        assertThat(user.getLoginId()).isEqualTo("oldhandle");
        verify(userRepository, never()).save(any());
    }

    @Test
    @DisplayName("changeLoginId: 소진 계정은 중복 검사보다 먼저 소진(ISE)으로 끊긴다 — 가드 순서")
    void changeLoginId_alreadyUsed_beatsDuplicateCheck() {
        User user = userWithHandle("oldhandle");
        user.changeLoginId("newhandle"); // 변경권 소진

        // 입력값이 이미 쓰이는 아이디여도, 사용자에게는 "이미 사용 중"이 아니라 "평생 1번"이 나가야 한다.
        assertThatThrownBy(() -> service.changeLoginId(user, "taken"))
                .isInstanceOf(IllegalStateException.class);

        verify(userRepository, never()).isLoginIdTaken(any());
        verify(userRepository, never()).save(any());
    }

    // --- 미검증 TOSS 계정의 이메일 재배정 (pre-hijacking 차단 정책 ②) ---

    @Test
    @DisplayName("reassignUnverifiedTossEmail: 세션을 먼저 끊고 그 다음에 이메일을 바꾼다 — 순서가 뒤집히면 옛 principal(이메일)로 인덱싱된 세션을 못 찾는다")
    void reassignUnverifiedTossEmail_invalidatesSessionsBeforeChangingEmail() {
        User toss = tossUnverified();

        service.reassignUnverifiedTossEmail(toss, "toss-uk1@noreply.booktimer.app");

        // SessionInvalidator는 principal 후보로 user.getEmail()을 읽는다 — 이메일을 먼저 바꾸면 합성 주소로
        // 찾게 되어 0건이 되고, 피해자 이메일 principal을 가진 옛 세션이 살아남는다(그 세션은 findByEmail
        // 폴백으로 새 구글 계정에 해석된다). 그래서 이 순서가 보안 그 자체다.
        var ordered = inOrder(sessionInvalidator, userRepository);
        ordered.verify(sessionInvalidator).invalidate(toss, null); // 남길 창 없음 — 본인 흐름이 아니다
        ordered.verify(userRepository).saveAndFlush(toss);
        assertThat(toss.getEmail()).isEqualTo("toss-uk1@noreply.booktimer.app");
        assertThat(toss.isEmailVerified()).isFalse();
        // 재배정 전에 발급된 VERIFICATION 토큰이 살아 있으면, 그 링크 클릭이 이메일 일치 확인 없이
        // verifyEmail()을 불러 **합성 주소가 검증됨**이 된다(라우팅 불가 주소로 넛지 메일이 나간다).
        verify(emailTokenRepository).deleteByUser(toss);
    }

    @Test
    @DisplayName("reassignUnverifiedTossEmail: 합성 주소가 이미 쓰이고 있으면 -{id} 접미로 피한다 — sanitize 접힘이 유니크 위반 500이 되지 않게")
    void reassignUnverifiedTossEmail_collidingSynthetic_fallsBackToIdSuffix() {
        User toss = tossUnverified();
        when(userRepository.existsByEmail("toss-uk1@noreply.booktimer.app")).thenReturn(true);

        service.reassignUnverifiedTossEmail(toss, "toss-uk1@noreply.booktimer.app");

        // syntheticEmail은 [^a-z0-9]를 지우므로 다른 userKey가 같은 주소로 접힐 수 있다. 그때 그대로 쓰면
        // uk_users_email 위반으로 피해자의 구글 로그인이 영구 500이 된다.
        assertThat(toss.getEmail()).isEqualTo("toss-uk1-7@noreply.booktimer.app");
        verify(userRepository).saveAndFlush(toss);
    }

    private User tossUnverified() {
        User user = User.ofOAuth(EMAIL, "토스유저", "Asia/Seoul", Role.USER, AuthProvider.TOSS);
        user.linkTossUserKey("uk-1");
        org.springframework.test.util.ReflectionTestUtils.setField(user, "id", 7L); // 접미 폴백이 쓰는 유일 키
        return user;
    }

    @Test
    @DisplayName("changeLoginId: 현재 아이디와 같으면 중복 검사 전에 IAE — 자기 자신이 '이미 사용 중'으로 오해석되지 않는다")
    void changeLoginId_sameAsCurrent_beatsDuplicateCheck() {
        User user = userWithHandle("oldhandle");

        assertThatThrownBy(() -> service.changeLoginId(user, "OldHandle"))
                .isInstanceOf(IllegalArgumentException.class);

        verify(userRepository, never()).isLoginIdTaken(any());
        verify(userRepository, never()).save(any());
    }

    // --- 탈퇴 한 줄 (REQ-615) ---

    @AfterEach
    void clearTxSync() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) TransactionSynchronizationManager.clearSynchronization();
    }

    private static List<String> purgedLines(CapturedOutput output) {
        return output.getAll().lines().filter(l -> l.contains("account purged")).toList();
    }

    @Test
    @DisplayName("REQ-615 · 커밋 뒤에만 탈퇴 줄을 남긴다 — 롤백이면 없고 같은 시험의 커밋은 남는다(userId · via, 이메일 없음)")
    void purgeLogsOnlyAfterCommit(CapturedOutput output) {
        User user = userWithHash();
        ReflectionTestUtils.setField(user, "id", 7L);
        when(userRepository.findByEmail(EMAIL)).thenReturn(Optional.of(user));
        when(passwordEncoder.matches("pw", STORED_HASH)).thenReturn(true);
        TransactionSynchronizationManager.initSynchronization();

        service.deleteAccount(EMAIL, "pw");
        List<TransactionSynchronization> syncs = TransactionSynchronizationManager.getSynchronizations();
        assertThat(purgedLines(output)).as("커밋 전").isEmpty();
        syncs.forEach(s -> s.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
        assertThat(purgedLines(output)).as("롤백").isEmpty();
        syncs.forEach(TransactionSynchronization::afterCommit);
        assertThat(purgedLines(output)).singleElement().asString()
                .contains("account purged userId=7 via=password").doesNotContain(EMAIL);
    }

    @Test
    @DisplayName("REQ-615 · 트랜잭션 밖이면 바로 남기고, 탈퇴 경로마다 via가 다르다(password · handle · toss · apple · kakao · toss-unlink · google-prehijack)")
    void purgeLineNamesThePath(CapturedOutput output) {
        when(userRepository.findByEmail(EMAIL)).thenReturn(Optional.of(userWithHash()), Optional.of(socialWithHandle())); // 첫 번째 = 비밀번호, 두 번째 = 핸들
        when(passwordEncoder.matches("pw", STORED_HASH)).thenReturn(true);
        service.deleteAccount(EMAIL, "pw");
        service.deleteSocialAccount(EMAIL, "googler");

        service.deleteTossVerifiedAccount(tossUser("uk-1"), "uk-1");

        User apple = User.ofOAuth(EMAIL, "애플", "Asia/Seoul", Role.USER, AuthProvider.APPLE);
        apple.linkAppleSub("a-sub");
        service.deleteAppleVerifiedAccount(apple, "a-sub");

        User kakao = User.ofOAuth(EMAIL, "카카오", "Asia/Seoul", Role.USER, AuthProvider.KAKAO);
        kakao.linkKakaoSub("k-sub");
        service.deleteProviderVerifiedAccount(kakao, AuthProvider.KAKAO, new VerifiedIdentity("k-sub", null, null));

        when(userRepository.findByTossUserKey("uk-2")).thenReturn(Optional.of(tossUser("uk-2"))); // 토스 말고 수단이 없다 → PURGED
        service.unlinkToss("uk-2");

        service.purgeUnverifiedLocalAccount(userWithHash());

        List<String> vias = purgedLines(output).stream().map(l -> l.replaceAll(".*via=(\\S+).*", "$1")).toList();
        assertThat(purgedLines(output)).allMatch(l -> l.matches(".*account purged userId=(\\d+|null) via=[a-z-]+"));
        assertThat(vias).containsExactly("password", "handle", "toss", "apple", "kakao", "toss-unlink", "google-prehijack");
    }
}
