package com.booktimer.web.api;

import com.booktimer.ai.AiBudgetService;
import com.booktimer.book.StudyBook;
import com.booktimer.book.StudyBookRepository;
import com.booktimer.study.ClaudeStudyAssistant;
import com.booktimer.study.StudyAi;
import com.booktimer.study.StudyAiUsage;
import com.booktimer.study.StudyAiDailyTotalRepository;
import com.booktimer.study.StudyAiUsageRepository;
import com.booktimer.study.StudyNoteRepository;
import com.booktimer.study.StudyNoteService;
import com.booktimer.user.Role;
import com.booktimer.user.StudyAiAccess;
import com.booktimer.user.User;
import com.booktimer.user.UserRegistrationService;
import com.booktimer.user.UserRepository;
import com.booktimer.testsupport.MockedBoundaryTest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 백지복습 API 통합 테스트 (H2) — <b>승인 게이트가 이 파일의 첫 관심사</b>다.
 *
 * <p>이 판이 승인제({@code StudyAiAccessService.requireApproved})의 <b>첫 호출자</b>다. 게이트가 새면
 * 남의 키로 돌아가는 유료 API가 전 사용자에게 열린다 — 그래서 「403이 떴다」로 끝내지 않고 <b>어댑터가
 * 아예 안 불렸는지</b>({@code verifyNoInteractions})와 <b>상한 행이 안 생겼는지</b>(usage 0행)까지 잰다.
 * 403만 재는 테스트는 「호출은 하고 결과만 버리는」 구현도 통과시킨다.
 *
 * <p>저장({@code POST /api/study/recall})은 <b>승인 없이도</b> 된다 — AI를 안 쓰는 글쓰기라 막을 이유가
 * 없고, 그래야 「AI 없이 저장만」 폴백이 성립한다.
 */
@MockedBoundaryTest
@Transactional
class StudyRecallApiControllerTest {

    private static final String SEOUL = "Asia/Seoul";

    @Autowired MockMvc mockMvc;
    @Autowired UserRegistrationService registrationService;
    @Autowired UserRepository userRepository;
    @Autowired StudyAiUsageRepository usageRepository;
    @Autowired StudyAiDailyTotalRepository dailyTotalRepository;
    @Autowired Clock clock;

    @Autowired StudyBookRepository studyBookRepository;
    @Autowired StudyNoteService noteService;

    /** 어댑터는 늘 목이다 — 네트워크 없이 「불렸나/안 불렸나」를 재는 것이 이 파일의 요점이다. */
    @Autowired ClaudeStudyAssistant assistant;

    /**
     * 필기 리포지터리만 <b>스파이</b>다(목이 아니다) — 평소엔 진짜로 동작해 정답지가 실제로 조립되고,
     * 「조회 실패」 한 테스트에서만 터뜨려 <b>상한 선점보다 앞인가</b>를 잰다.
     */
    @Autowired StudyNoteRepository noteRepository;

    private User register(String loginId) {
        registrationService.register(loginId + "@booktimer.com", "pw1234qwer!!", loginId,
                "닉네임_" + loginId, SEOUL, Role.USER, today());
        return userRepository.findByLoginId(loginId).orElseThrow();
    }

    private User registerWith(String loginId, StudyAiAccess access) {
        User user = register(loginId);
        Instant now = clock.instant();
        switch (access) {
            case NONE -> { }
            case PENDING -> user.requestStudyAi(now);
            case APPROVED -> {
                user.requestStudyAi(now);
                user.approveStudyAi(now);
            }
            case REJECTED -> {
                user.requestStudyAi(now);
                user.rejectStudyAi(now);
            }
        }
        return userRepository.save(user);
    }

    private LocalDate today() {
        return LocalDate.ofInstant(clock.instant(), ZoneId.of(SEOUL));
    }

    private void saveRecall(String loginId, String body) throws Exception {
        saveRecallOn(loginId, today(), body);
    }

    private String analyzeUrl() {
        return "/api/study/recall/" + today() + "/analyze";
    }

    /**
     * 전역 하루 상한이 <b>쓰였다가 되돌아왔는지</b>를 잰다.
     *
     * <p>행 존재와 {@code used == 0}을 <b>한 쌍으로</b> 보는 것이 요점이다 — {@code used == 0}만 보면
     * 호출부가 전역 카운터를 <b>아예 안 건드려도</b> 초록이라 계측기가 아니게 된다(행이 없으면 0이니까).
     */
    private void assertGlobalConsumedThenRefunded() {
        java.time.LocalDate utcToday = java.time.LocalDate.now(java.time.ZoneOffset.UTC);
        assertThat(dailyTotalRepository.findByUsageDate(utcToday))
                .as("전역 카운터 행 — 없으면 호출부가 전역 몫을 선점하지 않았다는 뜻")
                .isPresent()
                .get()
                .satisfies(t -> assertThat(t.getUsed())
                        .as("전역 몫이 환불되지 않았다 — 실패한 호출이 서비스 전체 예산을 먹는다")
                        .isZero());
    }

    private List<StudyAiUsage> usageOf(String loginId) {
        return usageRepository.findByUser(userRepository.findByLoginId(loginId).orElseThrow());
    }

    // ── 게이트: 승인 안 된 상태 셋은 전부 403이고, 어댑터도 상한도 건드리지 않는다 ──

    @Test
    @DisplayName("게이트: 미승인(NONE) 분석 → 403 · 어댑터 무호출 · 상한 행 0")
    void analyze_whenNotRequested_isForbiddenWithoutTouchingAnything() throws Exception {
        registerWith("gatenone", StudyAiAccess.NONE);
        saveRecall("gatenone", "오늘 배운 것을 적었어요");

        mockMvc.perform(post(analyzeUrl()).with(user("gatenone")).with(csrf()))
                .andExpect(status().isForbidden());

        verifyNoInteractions(assistant);
        assertThat(usageOf("gatenone")).isEmpty();
    }

    @Test
    @DisplayName("게이트: 대기 중(PENDING) 분석 → 403 · 어댑터 무호출 · 상한 행 0")
    void analyze_whenPending_isForbidden() throws Exception {
        registerWith("gatepending", StudyAiAccess.PENDING);
        saveRecall("gatepending", "오늘 배운 것을 적었어요");

        mockMvc.perform(post(analyzeUrl()).with(user("gatepending")).with(csrf()))
                .andExpect(status().isForbidden());

        verifyNoInteractions(assistant);
        assertThat(usageOf("gatepending")).isEmpty();
    }

    @Test
    @DisplayName("게이트: 거절(REJECTED) 분석 → 403 · 어댑터 무호출 · 상한 행 0")
    void analyze_whenRejected_isForbidden() throws Exception {
        registerWith("gaterejected", StudyAiAccess.REJECTED);
        saveRecall("gaterejected", "오늘 배운 것을 적었어요");

        mockMvc.perform(post(analyzeUrl()).with(user("gaterejected")).with(csrf()))
                .andExpect(status().isForbidden());

        verifyNoInteractions(assistant);
        assertThat(usageOf("gaterejected")).isEmpty();
    }

    @Test
    @DisplayName("게이트: 승인 회수 뒤에는 같은 사용자도 403 — 승인은 한 번 받으면 끝이 아니다")
    void analyze_afterRevoke_isForbidden() throws Exception {
        User user = registerWith("gaterevoked", StudyAiAccess.APPROVED);
        saveRecall("gaterevoked", "오늘 배운 것을 적었어요");
        user.revokeStudyAi(clock.instant());
        userRepository.save(user);

        mockMvc.perform(post(analyzeUrl()).with(user("gaterevoked")).with(csrf()))
                .andExpect(status().isForbidden())
                .andExpect(content().string(org.hamcrest.Matchers.containsString("승인")));

        verifyNoInteractions(assistant);
        assertThat(usageOf("gaterevoked")).isEmpty();
    }

    @Test
    @DisplayName("게이트: 미승인은 키가 있어도 403 — 「AI가 꺼졌다」가 아니라 「승인이 필요하다」다")
    void analyze_whenNotApprovedButKeyPresent_isForbiddenNot503() throws Exception {
        given(assistant.isEnabled()).willReturn(true);
        registerWith("gatekeyed", StudyAiAccess.NONE);
        saveRecall("gatekeyed", "오늘 배운 것을 적었어요");

        mockMvc.perform(post(analyzeUrl()).with(user("gatekeyed")).with(csrf()))
                .andExpect(status().isForbidden());

        // isEnabled 조차 묻지 않는다 — 게이트가 키 검사보다 앞이라는 뜻이다.
        org.mockito.Mockito.verify(assistant, org.mockito.Mockito.never()).analyzeRecall(any());
        assertThat(usageOf("gatekeyed")).isEmpty();
    }

    // ── agenda.aiEnabled — (키 있음 AND 승인됨)일 때만 true. 네 조합 전수 ──

    @Test
    @DisplayName("agenda.aiEnabled: 키 없음 × 미승인 → false")
    void aiEnabled_noKeyNotApproved_isFalse() throws Exception {
        given(assistant.isEnabled()).willReturn(false);
        registerWith("agendaa", StudyAiAccess.NONE);

        expectAiEnabled("agendaa", false);
    }

    @Test
    @DisplayName("agenda.aiEnabled: 키 없음 × 승인됨 → false (승인만으론 켜지지 않는다)")
    void aiEnabled_noKeyApproved_isFalse() throws Exception {
        given(assistant.isEnabled()).willReturn(false);
        registerWith("agendab", StudyAiAccess.APPROVED);

        expectAiEnabled("agendab", false);
    }

    @Test
    @DisplayName("agenda.aiEnabled: 키 있음 × 미승인 → false (키만으론 켜지지 않는다)")
    void aiEnabled_keyNotApproved_isFalse() throws Exception {
        given(assistant.isEnabled()).willReturn(true);
        registerWith("agendac", StudyAiAccess.PENDING);

        expectAiEnabled("agendac", false);
    }

    @Test
    @DisplayName("agenda.aiEnabled: 키 있음 × 승인됨 → true (유일하게 켜지는 조합)")
    void aiEnabled_keyApproved_isTrue() throws Exception {
        given(assistant.isEnabled()).willReturn(true);
        registerWith("agendad", StudyAiAccess.APPROVED);

        expectAiEnabled("agendad", true);
    }

    private void expectAiEnabled(String loginId, boolean expected) throws Exception {
        mockMvc.perform(get("/api/study/agenda").param("month", YearMonth.from(today()).toString())
                        .with(user(loginId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.aiEnabled").value(expected));
    }

    // ── 저장 — 승인과 무관하게 늘 된다(「AI 없이 저장만」이 성립하는 자리) ──

    @Test
    @DisplayName("저장: 미인증 → 로그인으로 차단 · CSRF 없으면 403")
    void save_requiresSessionAndCsrf() throws Exception {
        register("saveguard");

        mockMvc.perform(post("/api/study/recall").with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(bodyJson(today(), "글")))
                .andExpect(status().is3xxRedirection());

        mockMvc.perform(post("/api/study/recall").with(user("saveguard"))
                        .contentType(MediaType.APPLICATION_JSON).content(bodyJson(today(), "글")))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("저장: 같은 날 두 번 저장하면 덮어쓴다(하루 한 장) — 행이 늘지 않는다")
    void save_sameDateTwice_upserts() throws Exception {
        registerWith("saveupsert", StudyAiAccess.NONE);

        saveRecall("saveupsert", "첫 번째 글");
        saveRecall("saveupsert", "두 번째 글");

        mockMvc.perform(get("/api/study/recall/" + today()).with(user("saveupsert")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.body").value("두 번째 글"))
                .andExpect(jsonPath("$.analyzedAt").doesNotExist());
    }

    @Test
    @DisplayName("저장: 미래 날짜는 400 — 아직 오지 않은 날의 복습은 없다")
    void save_futureDate_isBadRequest() throws Exception {
        register("savefuture");

        mockMvc.perform(post("/api/study/recall").with(user("savefuture")).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(bodyJson(today().plusDays(1), "미래의 글")))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("보안: 에러 본문은 Accept: text/html로 와도 text/plain(UTF-8)으로 내려간다 — raw String 본문이 text/html로 협상되면 미래의 '…: ' + 사용자입력 메시지가 브라우저에서 렌더돼 반사 XSS가 되고, charset을 빼면 한글 메시지가 깨진다")
    void errorBody_isTextPlainUtf8_evenWhenHtmlRequested() throws Exception {
        register("savectype");

        org.springframework.mock.web.MockHttpServletResponse response =
                mockMvc.perform(post("/api/study/recall").with(user("savectype")).with(csrf())
                                .header("Accept", "text/html")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(bodyJson(today().plusDays(1), "미래의 글")))
                        .andExpect(status().isBadRequest())
                        .andReturn().getResponse();

        assertThat(response.getContentType()).startsWith("text/plain");
        // charset 누락이면 한글 메시지가 깨진다 — 이 단언이 그 회귀를 실제로 잡았다.
        assertThat(response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8))
                .isEqualTo(response.getContentAsString());
        assertThat(response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8))
                .isEqualTo("아직 오지 않은 날은 쓸 수 없어요");
    }

    @Test
    @DisplayName("저장: 빈 본문 400 · 8001자 400 — 경계 바로 안쪽(8000자)은 통과한다")
    void save_bodyLengthBoundaries() throws Exception {
        register("savelen");

        mockMvc.perform(post("/api/study/recall").with(user("savelen")).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(bodyJson(today(), "   ")))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/study/recall").with(user("savelen")).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(bodyJson(today(), "가".repeat(8001))))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/study/recall").with(user("savelen")).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(bodyJson(today(), "가".repeat(8000))))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("조회: 쓴 적 없는 날은 404 — 남의 글도 같은 404다(유저별 날짜 키)")
    void get_missingDate_isNotFound() throws Exception {
        register("getmissing");
        registerWith("getother", StudyAiAccess.NONE);
        saveRecall("getother", "남의 글");

        // 같은 날에 남이 쓴 글이 있어도, 내겐 없는 날이다
        mockMvc.perform(get("/api/study/recall/" + today()).with(user("getmissing")))
                .andExpect(status().isNotFound());
    }

    // ── 분석 (승인된 사용자) ──

    @Test
    @DisplayName("분석: 키가 없으면 503이고 상한은 안 깎인다 — 글은 저장돼 있다")
    void analyze_whenDisabled_is503WithoutSpendingShare() throws Exception {
        given(assistant.isEnabled()).willReturn(false);
        registerWith("andisabled", StudyAiAccess.APPROVED);
        saveRecall("andisabled", "오늘 배운 것");

        mockMvc.perform(post(analyzeUrl()).with(user("andisabled")).with(csrf()))
                .andExpect(status().isServiceUnavailable());

        assertThat(usageOf("andisabled")).isEmpty();
    }

    @Test
    @DisplayName("분석: 성공하면 정리·구멍·문제·모델·분석시각이 실린다")
    void analyze_success_savesThreeOutputs() throws Exception {
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis(
                "함수의 정의와 호출을 정리했어요.", List.of("반환값 설명이 빠졌어요"), List.of("함수의 반환값은 무엇인가요?")));
        registerWith("anok", StudyAiAccess.APPROVED);
        saveRecall("anok", "함수는 입력을 받아 출력을 낸다");

        mockMvc.perform(post(analyzeUrl()).with(user("anok")).with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.summary").value("함수의 정의와 호출을 정리했어요."))
                .andExpect(jsonPath("$.holes[0]").value("반환값 설명이 빠졌어요"))
                .andExpect(jsonPath("$.questions[0]").value("함수의 반환값은 무엇인가요?"))
                .andExpect(jsonPath("$.model").value("claude-sonnet-5-test"))
                .andExpect(jsonPath("$.analyzedAt").exists());
    }

    @Test
    @DisplayName("분석: 이미 분석된 글을 다시 분석하면 409 — 어댑터도 안 부른다")
    void analyze_twice_isConflict() throws Exception {
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제")));
        registerWith("antwice", StudyAiAccess.APPROVED);
        saveRecall("antwice", "오늘 배운 것");

        mockMvc.perform(post(analyzeUrl()).with(user("antwice")).with(csrf()))
                .andExpect(status().isOk());

        org.mockito.Mockito.clearInvocations(assistant);
        mockMvc.perform(post(analyzeUrl()).with(user("antwice")).with(csrf()))
                .andExpect(status().isConflict());

        org.mockito.Mockito.verify(assistant, org.mockito.Mockito.never()).analyzeRecall(any());
    }

    @Test
    @DisplayName("분석: 응답을 못 받으면 503이고 <b>깎았던 몫을 환불</b>한다 — 장애로 오늘 몫을 잃지 않는다")
    void analyze_whenUnavailable_refundsShare() throws Exception {
        given(assistant.isEnabled()).willReturn(true);
        given(assistant.analyzeRecall(any()))
                .willReturn(StudyAi.AiResult.fail(StudyAi.Failure.UNAVAILABLE));
        registerWith("anfail", StudyAiAccess.APPROVED);
        saveRecall("anfail", "오늘 배운 것");

        mockMvc.perform(post(analyzeUrl()).with(user("anfail")).with(csrf()))
                .andExpect(status().isServiceUnavailable());

        assertThat(usageOf("anfail")).allSatisfy(row -> assertThat(row.getUsed()).isZero());
        assertGlobalConsumedThenRefunded();

        // 환불됐으니 같은 날 다시 시도할 수 있다(이번엔 성공)
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of()));
        mockMvc.perform(post(analyzeUrl()).with(user("anfail")).with(csrf()))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("분석: 429(레이트리밋)도 환불한다 — 문구는 「잠시 후 다시」")
    void analyze_whenRateLimited_is429AndRefunds() throws Exception {
        given(assistant.isEnabled()).willReturn(true);
        given(assistant.analyzeRecall(any()))
                .willReturn(StudyAi.AiResult.fail(StudyAi.Failure.RATE_LIMITED));
        registerWith("anlimited", StudyAiAccess.APPROVED);
        saveRecall("anlimited", "오늘 배운 것");

        mockMvc.perform(post(analyzeUrl()).with(user("anlimited")).with(csrf()))
                .andExpect(status().isTooManyRequests());

        assertThat(usageOf("anlimited")).allSatisfy(row -> assertThat(row.getUsed()).isZero());
    }

    @Test
    @DisplayName("REQ-08 · 분석 결과가 비면(정리 빈값) 503이고 저장하지 않으며, 원가가 있어 하루 몫을 돌려주지 않는다")
    void analyze_whenResultIsEmptyAfterNormalize_is503() throws Exception {
        // 운영에서 성공 응답은 늘 원가가 있다 — 원가 0 성공은 나올 수 없는 조합이다
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("   ", List.of("구멍"), List.of("문제")), 5_500);
        registerWith("anempty", StudyAiAccess.APPROVED);
        saveRecall("anempty", "오늘 배운 것");
        int g = globalUsed();

        mockMvc.perform(post(analyzeUrl()).with(user("anempty")).with(csrf()))
                .andExpect(status().isServiceUnavailable());

        mockMvc.perform(get("/api/study/recall/" + today()).with(user("anempty")))
                .andExpect(jsonPath("$.analyzedAt").doesNotExist())
                .andExpect(jsonPath("$.body").value("오늘 배운 것"));
        assertThat(usageOf("anempty")).singleElement().satisfies(row -> assertThat(row.getUsed()).isEqualTo(1));
        assertThat(globalUsed()).isEqualTo(g + 1);
    }

    @Test
    @DisplayName("분석: 오늘 몫(1회)을 다 쓰면 429이고 어댑터를 안 부른다 — 상한이 호출보다 앞이다")
    void analyze_whenDailyCapSpent_is429WithoutCallingAdapter() throws Exception {
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of()));
        registerWith("ancap", StudyAiAccess.APPROVED);
        LocalDate yesterday = today().minusDays(1);
        saveRecallOn("ancap", yesterday, "어제 배운 것");
        saveRecall("ancap", "오늘 배운 것");

        // 어제 글을 분석하면 오늘 몫(ANALYZE 1)이 소진된다 — 상한 날짜는 「호출한 날」이다
        mockMvc.perform(post("/api/study/recall/" + yesterday + "/analyze").with(user("ancap")).with(csrf()))
                .andExpect(status().isOk());

        org.mockito.Mockito.clearInvocations(assistant);
        mockMvc.perform(post(analyzeUrl()).with(user("ancap")).with(csrf()))
                .andExpect(status().isTooManyRequests());

        org.mockito.Mockito.verify(assistant, org.mockito.Mockito.never()).analyzeRecall(any());
    }

    @Test
    @DisplayName("분석 후 본문을 고치면 분석 결과가 비워진다 — 옛 분석이 새 글에 붙어 있으면 거짓이다")
    void save_afterAnalysis_clearsStaleAnalysis() throws Exception {
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of("구멍"), List.of("문제")));
        registerWith("anstale", StudyAiAccess.APPROVED);
        saveRecall("anstale", "처음 쓴 글");
        mockMvc.perform(post(analyzeUrl()).with(user("anstale")).with(csrf()))
                .andExpect(status().isOk());

        saveRecall("anstale", "고쳐 쓴 글");

        mockMvc.perform(get("/api/study/recall/" + today()).with(user("anstale")))
                .andExpect(jsonPath("$.body").value("고쳐 쓴 글"))
                .andExpect(jsonPath("$.summary").doesNotExist())
                .andExpect(jsonPath("$.analyzedAt").doesNotExist())
                .andExpect(jsonPath("$.holes").isEmpty())
                .andExpect(jsonPath("$.questions").isEmpty());
    }

    @Test
    @DisplayName("agenda: 그 달의 복습 표식이 실린다 — 분석 여부와 다음날 문제 유무")
    void agenda_carriesRecallMarks() throws Exception {
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제 하나")));
        registerWith("agendamarks", StudyAiAccess.APPROVED);
        saveRecall("agendamarks", "오늘 배운 것");
        mockMvc.perform(post(analyzeUrl()).with(user("agendamarks")).with(csrf()))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/study/agenda").param("month", YearMonth.from(today()).toString())
                        .with(user("agendamarks")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.recalls[0].date").value(today().toString()))
                .andExpect(jsonPath("$.recalls[0].analyzed").value(true))
                .andExpect(jsonPath("$.recalls[0].hasQuestions").value(true))
                .andExpect(jsonPath("$.remaining.analyze").value(0));
    }

    private void givenAnalysis(ClaudeStudyAssistant.RecallAnalysis analysis) {
        given(assistant.isEnabled()).willReturn(true);
        given(assistant.model()).willReturn("claude-sonnet-5-test");
        given(assistant.analyzeRecall(any())).willReturn(StudyAi.AiResult.ok(analysis));
    }

    private static String bodyJson(LocalDate date, String body) {
        return """
                {"date":"%s","subject":"정보처리기사","scope":"3장 함수","body":"%s","source":"TEXT"}
                """.formatted(date, body);
    }

    private void saveRecallOn(String loginId, LocalDate date, String body) throws Exception {
        mockMvc.perform(post("/api/study/recall").with(user(loginId)).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON).content(bodyJson(date, body)))
                .andExpect(status().isOk());
    }

    // ── 사진 전사 (PR-4) ──

    /**
     * 게이트가 이 엔드포인트에서 특히 중요한 이유: 사진 전사는 <b>입력 크기가 글보다 크고</b>(장당 수천
     * 토큰) 승인 없이 열리면 비용이 가장 빨리 새는 문이다. 그래서 「403이 떴다」로 끝내지 않고 어댑터
     * 무호출·상한 행 0까지 함께 잰다 — 게이트가 검증·상한보다 <b>앞</b>이라는 순서의 계측기다.
     */
    @Test
    @DisplayName("전사 게이트: 미승인(NONE) → 403 · 어댑터 무호출 · 상한 행 0")
    void transcribe_whenNotApproved_isForbiddenWithoutTouchingAnything() throws Exception {
        registerWith("trgate", StudyAiAccess.NONE);

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(jpeg("images", 1024)).with(user("trgate")).with(csrf()))
                .andExpect(status().isForbidden());

        verifyNoInteractions(assistant);
        assertThat(usageOf("trgate")).isEmpty();
    }

    @Test
    @DisplayName("전사 게이트: 대기·거절 상태도 403 — 신청만으론 열리지 않는다")
    void transcribe_whenPendingOrRejected_isForbidden() throws Exception {
        registerWith("trpending", StudyAiAccess.PENDING);
        registerWith("trrejected", StudyAiAccess.REJECTED);

        for (String loginId : List.of("trpending", "trrejected")) {
            mockMvc.perform(multipart("/api/study/recall/transcribe")
                            .file(jpeg("images", 1024)).with(user(loginId)).with(csrf()))
                    .andExpect(status().isForbidden());
        }
        verifyNoInteractions(assistant);
    }

    @Test
    @DisplayName("전사: 사진이 한 장도 없으면 400 — 빈 요청으로 상한을 깎지 않는다")
    void transcribe_withoutImages_isBadRequest() throws Exception {
        registerWith("trzero", StudyAiAccess.APPROVED);
        given(assistant.isEnabled()).willReturn(true);

        mockMvc.perform(multipart("/api/study/recall/transcribe").with(user("trzero")).with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(content().string("사진을 한 장 이상 올려 주세요"));

        assertThat(usageOf("trzero")).isEmpty();
    }

    @Test
    @DisplayName("전사: 4장이면 400 — 장수 제한이 어댑터 호출보다 앞이다")
    void transcribe_withFourImages_isBadRequest() throws Exception {
        registerWith("trfour", StudyAiAccess.APPROVED);
        given(assistant.isEnabled()).willReturn(true);

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(jpeg("images", 10)).file(jpeg("images", 10))
                        .file(jpeg("images", 10)).file(jpeg("images", 10))
                        .with(user("trfour")).with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(content().string("사진은 3장까지 올릴 수 있어요"));

        org.mockito.Mockito.verify(assistant, org.mockito.Mockito.never()).transcribe(any());
        assertThat(usageOf("trfour")).isEmpty();
    }

    @Test
    @DisplayName("전사: heic 등 지원하지 않는 형식은 400 — iOS 기본 포맷이 그대로 올라오는 자리다")
    void transcribe_withUnsupportedType_isBadRequest() throws Exception {
        registerWith("trheic", StudyAiAccess.APPROVED);
        given(assistant.isEnabled()).willReturn(true);

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(new MockMultipartFile("images", "memo.heic", "image/heic", new byte[64]))
                        .with(user("trheic")).with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(content().string("JPG·PNG로 올려 주세요"));

        org.mockito.Mockito.verify(assistant, org.mockito.Mockito.never()).transcribe(any());
    }

    @Test
    @DisplayName("전사: 3MB를 넘는 사진은 413 — 500이 아니다(U-5)")
    void transcribe_withTooLargeImage_isPayloadTooLarge() throws Exception {
        registerWith("trbig", StudyAiAccess.APPROVED);
        given(assistant.isEnabled()).willReturn(true);

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(jpeg("images", 3 * 1024 * 1024 + 1)).with(user("trbig")).with(csrf()))
                .andExpect(status().isPayloadTooLarge())
                .andExpect(content().string("사진은 3MB 이하로 올려 주세요"));

        org.mockito.Mockito.verify(assistant, org.mockito.Mockito.never()).transcribe(any());
        assertThat(usageOf("trbig")).isEmpty();
    }

    @Test
    @DisplayName("전사: 키가 없으면 503이고 상한은 안 깎인다")
    void transcribe_whenDisabled_is503WithoutSpendingShare() throws Exception {
        registerWith("trdisabled", StudyAiAccess.APPROVED);
        given(assistant.isEnabled()).willReturn(false);

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(jpeg("images", 1024)).with(user("trdisabled")).with(csrf()))
                .andExpect(status().isServiceUnavailable());

        assertThat(usageOf("trdisabled")).isEmpty();
    }

    @Test
    @DisplayName("전사: 성공하면 읽은 글과 unreadable 플래그만 돌려준다 — 서버에 아무것도 저장하지 않는다")
    void transcribe_success_returnsTextOnly() throws Exception {
        registerWith("trok", StudyAiAccess.APPROVED);
        givenTranscript(new ClaudeStudyAssistant.Transcript("1. 함수의 정의\n2. 호출 규약 [?]", false));

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(jpeg("images", 1024)).with(user("trok")).with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value("1. 함수의 정의\n2. 호출 규약 [?]"))
                .andExpect(jsonPath("$.unreadable").value(false));

        // 전사와 분석 사이에 서버 상태가 없다 — 그날 글은 여전히 「쓴 적 없음」이다
        mockMvc.perform(get("/api/study/recall/" + today()).with(user("trok")))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("전사: 글씨를 전혀 못 읽으면 200 unreadable=true — 실패가 아니라 「못 읽었다」는 답이다")
    void transcribe_whenUnreadable_isOkWithFlag() throws Exception {
        registerWith("trunread", StudyAiAccess.APPROVED);
        givenTranscript(new ClaudeStudyAssistant.Transcript("", true));

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(jpeg("images", 1024)).with(user("trunread")).with(csrf()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value(""))
                .andExpect(jsonPath("$.unreadable").value(true));
    }

    @Test
    @DisplayName("전사: 모델이 요청을 거부하면 400 「사진을 읽을 수 없어요」 + 환불 — 분석 쪽 문구와 다르다")
    void transcribe_whenBadInput_is400AndRefunds() throws Exception {
        registerWith("trbad", StudyAiAccess.APPROVED);
        given(assistant.isEnabled()).willReturn(true);
        given(assistant.transcribe(any()))
                .willReturn(StudyAi.AiResult.fail(StudyAi.Failure.BAD_INPUT));

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(jpeg("images", 1024)).with(user("trbad")).with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(content().string("사진을 읽을 수 없어요"));

        assertThat(usageOf("trbad")).allSatisfy(row -> assertThat(row.getUsed()).isZero());
        assertGlobalConsumedThenRefunded();
    }

    @Test
    @DisplayName("전사: 오늘 몫 3회를 다 쓰면 429이고 어댑터를 안 부른다")
    void transcribe_whenDailyCapSpent_is429WithoutCallingAdapter() throws Exception {
        registerWith("trcap", StudyAiAccess.APPROVED);
        givenTranscript(new ClaudeStudyAssistant.Transcript("읽은 글", false));

        for (int i = 0; i < 3; i++) {
            mockMvc.perform(multipart("/api/study/recall/transcribe")
                            .file(jpeg("images", 512)).with(user("trcap")).with(csrf()))
                    .andExpect(status().isOk());
        }

        org.mockito.Mockito.clearInvocations(assistant);
        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(jpeg("images", 512)).with(user("trcap")).with(csrf()))
                .andExpect(status().isTooManyRequests());

        org.mockito.Mockito.verify(assistant, org.mockito.Mockito.never()).transcribe(any());
    }

    @Test
    @DisplayName("전사: 세 장까지는 그대로 어댑터에 넘어간다 — 바이트와 형식이 보존된다")
    void transcribe_passesEveryImageThrough() throws Exception {
        registerWith("trpass", StudyAiAccess.APPROVED);
        givenTranscript(new ClaudeStudyAssistant.Transcript("읽은 글", false));

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(new MockMultipartFile("images", "a.jpg", "image/jpeg", new byte[] {1, 2}))
                        .file(new MockMultipartFile("images", "b.png", "image/png", new byte[] {3}))
                        .file(new MockMultipartFile("images", "c.webp", "image/webp", new byte[] {4}))
                        .with(user("trpass")).with(csrf()))
                .andExpect(status().isOk());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ClaudeStudyAssistant.ImagePart>> captor = ArgumentCaptor.forClass(List.class);
        org.mockito.Mockito.verify(assistant).transcribe(captor.capture());
        assertThat(captor.getValue()).hasSize(3);
        assertThat(captor.getValue().get(0).mediaType()).isEqualTo("image/jpeg");
        assertThat(captor.getValue().get(0).bytes()).containsExactly(1, 2);
        assertThat(captor.getValue().get(2).mediaType()).isEqualTo("image/webp");
    }

    /**
     * 화면이 「읽어 오기 (N회 남음)」을 그리고 0이면 버튼을 잠그는 근거가 이 값이다 — 0으로 고정돼 있으면
     * 승인된 사용자에게도 사진 기능이 <b>영영 잠긴 채</b> 뜬다(PR-3까지는 버튼이 없어 0이 맞았다).
     */
    @Test
    @DisplayName("agenda: 남은 전사 몫이 실값으로 실리고, 한 번 쓰면 줄어든다")
    void agenda_carriesRemainingTranscribe() throws Exception {
        registerWith("agendatr", StudyAiAccess.APPROVED);
        givenTranscript(new ClaudeStudyAssistant.Transcript("읽은 글", false));

        expectRemainingTranscribe("agendatr", 3);

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(jpeg("images", 512)).with(user("agendatr")).with(csrf()))
                .andExpect(status().isOk());

        expectRemainingTranscribe("agendatr", 2);
    }

    private void expectRemainingTranscribe(String loginId, int expected) throws Exception {
        mockMvc.perform(get("/api/study/agenda").param("month", YearMonth.from(today()).toString())
                        .with(user(loginId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.remaining.transcribe").value(expected));
    }

    private void givenTranscript(ClaudeStudyAssistant.Transcript transcript) {
        given(assistant.isEnabled()).willReturn(true);
        given(assistant.transcribe(any())).willReturn(StudyAi.AiResult.ok(transcript));
    }

    private static MockMultipartFile jpeg(String name, int size) {
        return new MockMultipartFile(name, "memo.jpg", "image/jpeg", new byte[size]);
    }

    // ── 채점 연동 (PR-3): 그 책의 필기가 정답지로 어댑터까지 간다 ─────────────────
    //
    // 이 기능 전체의 목적이 여기서 완성된다 — 구멍 판정이 「범위」 추측에서 <b>필기 대조</b>로 바뀐다.
    // 그래서 재는 것은 「분석이 200이더라」가 아니라 <b>어댑터가 실제로 무엇을 받았는가</b>다(captor).
    // 200만 보는 테스트는 정답지를 통째로 빠뜨린 구현도 통과시킨다.

    private StudyBook bookOf(String loginId, String title) {
        User user = userRepository.findByLoginId(loginId).orElseThrow();
        return studyBookRepository.save(StudyBook.register(user, title, "저자", null, null, null, null));
    }

    private void writeNote(String loginId, StudyBook book, String title, String body) {
        noteService.create(userRepository.findByLoginId(loginId).orElseThrow(), book, title, body);
    }

    private String capturedNotes(String loginId) throws Exception {
        mockMvc.perform(post(analyzeUrl()).with(user(loginId)).with(csrf()))
                .andExpect(status().isOk());
        ArgumentCaptor<ClaudeStudyAssistant.RecallInput> captor =
                ArgumentCaptor.forClass(ClaudeStudyAssistant.RecallInput.class);
        org.mockito.Mockito.verify(assistant).analyzeRecall(captor.capture());
        return captor.getValue().notes();
    }

    @Test
    @DisplayName("분석: 그 책의 필기가 정답지로 어댑터에 실린다 — 제목·본문이 헤더와 함께")
    void analyze_withBook_passesTheBooksNotesAsReference() throws Exception {
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제")));
        registerWith("annotes", StudyAiAccess.APPROVED);
        StudyBook book = bookOf("annotes", "정보처리기사 실기");
        writeNote("annotes", book, "3장 함수", "매개변수는 값 호출과 참조 호출로 갈린다");
        saveRecallWithBook("annotes", book, "함수는 입력을 받아 출력을 낸다");

        assertThat(capturedNotes("annotes"))
                .contains("### 필기: 3장 함수")
                .contains("매개변수는 값 호출과 참조 호출로 갈린다");
    }

    @Test
    @DisplayName("분석: 책 없이 쓴 글은 정답지가 null — 필기를 걸 연결고리가 없다")
    void analyze_withoutBook_passesNullNotes() throws Exception {
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제")));
        registerWith("annobook", StudyAiAccess.APPROVED);
        StudyBook book = bookOf("annobook", "정보처리기사 실기");
        writeNote("annobook", book, "3장 함수", "이 필기는 채점에 들어가면 안 된다");
        saveRecall("annobook", "책 없이 쓴 글"); // bookId 없이 저장

        assertThat(capturedNotes("annobook")).isNull();
    }

    @Test
    @DisplayName("분석: 책은 골랐는데 필기가 0장이면 정답지는 null — 빈 문자열이 아니다(「없음」을 말해야 한다)")
    void analyze_withBookButNoNotes_passesNullNotes() throws Exception {
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제")));
        registerWith("annonote", StudyAiAccess.APPROVED);
        saveRecallWithBook("annonote", bookOf("annonote", "정보처리기사 실기"), "오늘 배운 것");

        assertThat(capturedNotes("annonote")).isNull();
    }

    @Test
    @DisplayName("분석: 다른 책의 필기는 안 들어간다 — 정답지는 그 책의 것뿐이다")
    void analyze_notesOfAnotherBook_areNotIncluded() throws Exception {
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제")));
        registerWith("anotherbook", StudyAiAccess.APPROVED);
        StudyBook studied = bookOf("anotherbook", "정보처리기사 실기");
        writeNote("anotherbook", bookOf("anotherbook", "토익 보카"), "Day 1", "abandon 은 버리다");
        saveRecallWithBook("anotherbook", studied, "오늘 배운 것");

        assertThat(capturedNotes("anotherbook")).isNull();
    }

    /**
     * <b>정답지 조회는 상한 선점보다 앞이다.</b> 순서를 뒤집으면 필기 조회가 실패한 사용자는 아무 분석도
     * 못 받은 채 오늘 몫을 잃는다 — 환불 경로는 <b>어댑터 실패</b>에만 붙어 있어 여기까진 닿지 않는다.
     */
    @Test
    @DisplayName("분석: 정답지 조회가 실패해도 오늘 몫은 안 깎인다 — 조회가 상한 선점보다 앞이라는 계측기")
    void analyze_whenNoteLookupFails_doesNotSpendTodaysShare() throws Exception {
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제")));
        registerWith("annotefail", StudyAiAccess.APPROVED);
        saveRecallWithBook("annotefail", bookOf("annotefail", "정보처리기사 실기"), "오늘 배운 것");
        org.mockito.BDDMockito.willThrow(new IllegalStateException("필기 조회 장애"))
                .given(noteRepository).findByUserAndBookOrderByUpdatedAtDescIdDesc(any(), any());

        mockMvc.perform(post(analyzeUrl()).with(user("annotefail")).with(csrf()))
                .andExpect(status().isInternalServerError());

        assertThat(usageOf("annotefail"))
                .as("조회가 상한 선점 뒤에 있으면 여기 행이 남는다 — 환불도 안 된다(어댑터 실패가 아니므로)")
                .isEmpty();
        assertThat(dailyTotalRepository.findByUsageDate(LocalDate.now(java.time.ZoneOffset.UTC)))
                .as("전역 몫도 마찬가지 — 실패한 요청이 서비스 전체 예산을 먹으면 안 된다")
                .isEmpty();
    }

    private void saveRecallWithBook(String loginId, StudyBook book, String body) throws Exception {
        mockMvc.perform(post("/api/study/recall").with(user(loginId)).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"date":"%s","bookId":%d,"subject":"정보처리기사","scope":"3장 함수","body":"%s","source":"TEXT"}
                                """.formatted(today(), book.getId(), body)))
                .andExpect(status().isOk());
    }

    // ── 월 원가 상한(글쓰기와 공용 — 2026-12-06 계획 REQ-01 ~ 03) ─────────────────
    //
    // 누적이 0에서 출발한다고 가정하지 않는다 — H2 메모리 DB를 같은 JVM의 컨텍스트들이 나눠 쓰고, 커밋하는 시험이 남긴
    // 누적이 있을 수 있다. 그래서 경계는 spent(now)를 빼서 맞추고, 가산은 차이로 단언한다.

    @Autowired AiBudgetService budgetService;
    // 시험 설정(src/test/resources)엔 이 키가 없어 운영 기본값 100을 시험 쪽에 따로 적는다 — 코드의 @Value 기본값을
    // 따라 읽으면 코드가 틀려도 시험이 같이 틀린다. 시험 설정에 키를 넣으면 그 값을 읽는다.
    @Value("${booktimer.ai.monthly-budget-usd:100}") BigDecimal capUsd;

    private long cap() {
        return capUsd.movePointRight(6).longValueExact();
    }

    private void givenAnalysis(ClaudeStudyAssistant.RecallAnalysis analysis, long cost) {
        givenAnalysis(analysis);
        given(assistant.analyzeRecall(any())).willReturn(StudyAi.AiResult.ok(analysis, cost));
    }

    private org.springframework.test.web.servlet.ResultActions transcribeOne(String loginId) throws Exception {
        return mockMvc.perform(multipart("/api/study/recall/transcribe")
                .file(jpeg("images", 1024)).with(user(loginId)).with(csrf()));
    }

    @Test
    @DisplayName("REQ-01 · 월 누적이 상한 − 1 micro-USD면 분석은 그대로 진행한다")
    void monthlyCap_oneBelow_analyzes() throws Exception {
        Instant now = clock.instant();
        registerWith("mcbelow", StudyAiAccess.APPROVED);
        saveRecall("mcbelow", "오늘 배운 것");
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제")));
        assertThat(budgetService.spent(now)).as("다른 시험이 커밋한 누적이 상한 근처까지 남았다").isLessThan(cap() - 1);
        budgetService.add(now, cap() - 1 - budgetService.spent(now));

        mockMvc.perform(post(analyzeUrl()).with(user("mcbelow")).with(csrf()))
                .andExpect(status().isOk());

        verify(assistant, times(1)).analyzeRecall(any());
    }

    @Test
    @DisplayName("REQ-01 · 월 누적이 상한이면 분석은 호출 전에 503 — 어댑터 0 · 하루 몫 그대로")
    void monthlyCap_reached_analyzeIs503BeforeAdapter() throws Exception {
        Instant now = clock.instant();
        registerWith("mcfull", StudyAiAccess.APPROVED);
        saveRecall("mcfull", "오늘 배운 것");
        budgetService.add(now, cap());
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제")));

        mockMvc.perform(post(analyzeUrl()).with(user("mcfull")).with(csrf()))
                .andExpect(status().isServiceUnavailable())
                .andExpect(content().string(containsString("이번 달")));

        verify(assistant, never()).analyzeRecall(any());
        assertThat(usageOf("mcfull")).isEmpty();
    }

    @Test
    @DisplayName("REQ-01 · 월 상한이 차도 키가 없으면 분석은 「꺼져 있어요」 503이다 — 키 확인이 상한보다 앞")
    void monthlyCap_reached_noKeyFirst_analyze() throws Exception {
        Instant now = clock.instant();
        registerWith("mcnokey", StudyAiAccess.APPROVED);
        saveRecall("mcnokey", "오늘 배운 것");
        budgetService.add(now, cap());
        given(assistant.isEnabled()).willReturn(false);

        mockMvc.perform(post(analyzeUrl()).with(user("mcnokey")).with(csrf()))
                .andExpect(status().isServiceUnavailable())
                .andExpect(content().string(containsString("꺼져 있어요")))
                .andExpect(content().string(not(containsString("이번 달"))));

        assertThat(usageOf("mcnokey")).isEmpty();
    }

    @Test
    @DisplayName("REQ-02 · 월 누적이 상한이면 사진 읽기도 호출 전에 503 — 어댑터 0 · 하루 몫 그대로")
    void monthlyCap_reached_transcribeIs503BeforeAdapter() throws Exception {
        Instant now = clock.instant();
        registerWith("mctrfull", StudyAiAccess.APPROVED);
        budgetService.add(now, cap());
        givenTranscript(new ClaudeStudyAssistant.Transcript("읽은 글", false));

        transcribeOne("mctrfull")
                .andExpect(status().isServiceUnavailable())
                .andExpect(content().string(containsString("이번 달")));

        verify(assistant, never()).transcribe(any());
        assertThat(usageOf("mctrfull")).isEmpty();
    }

    @Test
    @DisplayName("REQ-02 · 월 상한이 차도 사진 4장은 400이다 — 요청 검증이 상한보다 앞")
    void monthlyCap_reached_fourImagesIs400First() throws Exception {
        Instant now = clock.instant();
        registerWith("mctrfour", StudyAiAccess.APPROVED);
        budgetService.add(now, cap());
        given(assistant.isEnabled()).willReturn(true);

        mockMvc.perform(multipart("/api/study/recall/transcribe")
                        .file(jpeg("images", 10)).file(jpeg("images", 10))
                        .file(jpeg("images", 10)).file(jpeg("images", 10))
                        .with(user("mctrfour")).with(csrf()))
                .andExpect(status().isBadRequest())
                .andExpect(content().string("사진은 3장까지 올릴 수 있어요"));

        verify(assistant, never()).transcribe(any());
    }

    @Test
    @DisplayName("REQ-02 · 월 상한이 차도 키가 없으면 사진 읽기는 「꺼져 있어요」 503이다 — 키 확인이 상한보다 앞")
    void monthlyCap_reached_noKeyFirst_transcribe() throws Exception {
        Instant now = clock.instant();
        registerWith("mctrnokey", StudyAiAccess.APPROVED);
        budgetService.add(now, cap());
        given(assistant.isEnabled()).willReturn(false);

        transcribeOne("mctrnokey")
                .andExpect(status().isServiceUnavailable())
                .andExpect(content().string(containsString("꺼져 있어요")))
                .andExpect(content().string(not(containsString("이번 달"))));
    }

    @Test
    @DisplayName("REQ-03 · 분석 성공 원가가 월 누적에 더해진다")
    void monthlyCost_analyzeSuccessAdds() throws Exception {
        Instant now = clock.instant();
        registerWith("mcaddok", StudyAiAccess.APPROVED);
        saveRecall("mcaddok", "오늘 배운 것");
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제")), 12_345);
        long before = budgetService.spent(now);

        mockMvc.perform(post(analyzeUrl()).with(user("mcaddok")).with(csrf()))
                .andExpect(status().isOk());

        assertThat(budgetService.spent(now) - before).isEqualTo(12_345);
    }

    @Test
    @DisplayName("REQ-03 · 응답을 받고 실패한 분석도 원가를 더한다")
    void monthlyCost_analyzeFailureAdds() throws Exception {
        Instant now = clock.instant();
        registerWith("mcaddfail", StudyAiAccess.APPROVED);
        saveRecall("mcaddfail", "오늘 배운 것");
        given(assistant.isEnabled()).willReturn(true);
        given(assistant.analyzeRecall(any())).willReturn(StudyAi.AiResult.fail(StudyAi.Failure.UNAVAILABLE, 7_000));
        long before = budgetService.spent(now);

        mockMvc.perform(post(analyzeUrl()).with(user("mcaddfail")).with(csrf()))
                .andExpect(status().isServiceUnavailable());

        // 하루 몫은 단언하지 않는다 — Q1 (나)가 바꾸는 값이라 REQ-08 시험이 잰다.
        assertThat(budgetService.spent(now) - before).isEqualTo(7_000);
    }

    @Test
    @DisplayName("REQ-03 · 결과가 비어 저장하지 않은 분석도 원가를 더한다")
    void monthlyCost_analyzeEmptyAdds() throws Exception {
        Instant now = clock.instant();
        registerWith("mcaddempty", StudyAiAccess.APPROVED);
        saveRecall("mcaddempty", "오늘 배운 것");
        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("   ", List.of("구멍"), List.of("문제")), 5_000);
        long before = budgetService.spent(now);

        mockMvc.perform(post(analyzeUrl()).with(user("mcaddempty")).with(csrf()))
                .andExpect(status().isServiceUnavailable());

        assertThat(budgetService.spent(now) - before).isEqualTo(5_000);
    }

    @Test
    @DisplayName("REQ-03 · 사진 읽기 원가는 성공과 실패 모두 월 누적에 더해진다")
    void monthlyCost_transcribeAddsBoth() throws Exception {
        Instant now = clock.instant();
        registerWith("mctradd", StudyAiAccess.APPROVED);
        given(assistant.isEnabled()).willReturn(true);
        given(assistant.transcribe(any())).willReturn(
                StudyAi.AiResult.ok(new ClaudeStudyAssistant.Transcript("읽은 글", false), 3_000),
                StudyAi.AiResult.fail(StudyAi.Failure.UNAVAILABLE, 2_000));
        long before = budgetService.spent(now);

        transcribeOne("mctradd").andExpect(status().isOk());
        assertThat(budgetService.spent(now) - before).isEqualTo(3_000);

        transcribeOne("mctradd").andExpect(status().isServiceUnavailable());
        assertThat(budgetService.spent(now) - before).isEqualTo(5_000);
    }

    // ── 돈이 나간 실패는 하루 몫을 돌려주지 않는다(2026-12-06 계획 REQ-08 · 09 — Q1 (나)) ──────────

    /** 전역 하루 카운터 — 서비스와 같은 {@code Clock} 빈으로 날짜를 만든다. 출발값이 0이 아닐 수 있어 차이로만 쓴다. */
    private int globalUsed() {
        return dailyTotalRepository.findByUsageDate(LocalDate.ofInstant(clock.instant(), java.time.ZoneOffset.UTC))
                .map(com.booktimer.study.StudyAiDailyTotal::getUsed).orElse(0);
    }

    @Test
    @DisplayName("REQ-08 · 응답을 받고 실패한 분석은 하루 몫을 돌려주지 않는다 — 그날 다시 누르면 429이고 어댑터를 안 부른다")
    void analyze_chargedFailure_keepsShare() throws Exception {
        given(assistant.isEnabled()).willReturn(true);
        given(assistant.analyzeRecall(any()))
                .willReturn(StudyAi.AiResult.fail(StudyAi.Failure.UNAVAILABLE, 6_500));
        registerWith("anchg", StudyAiAccess.APPROVED);
        saveRecall("anchg", "오늘 배운 것");
        int g = globalUsed();

        mockMvc.perform(post(analyzeUrl()).with(user("anchg")).with(csrf()))
                .andExpect(status().isServiceUnavailable());
        assertThat(usageOf("anchg")).singleElement().satisfies(row -> assertThat(row.getUsed()).isEqualTo(1));
        assertThat(globalUsed()).isEqualTo(g + 1);

        mockMvc.perform(post(analyzeUrl()).with(user("anchg")).with(csrf()))
                .andExpect(status().isTooManyRequests());
        verify(assistant, times(1)).analyzeRecall(any());
    }

    @Test
    @DisplayName("REQ-08 · 사진 읽기는 응답을 받아 원가가 있는 실패면 몫을 돌려주지 않고, 원가가 0이거나 응답이 없으면 돌려준다")
    void transcribe_chargedFailure_keepsShare() throws Exception {
        Instant now = clock.instant();
        registerWith("trchg", StudyAiAccess.APPROVED);
        given(assistant.isEnabled()).willReturn(true);
        given(assistant.transcribe(any())).willReturn(
                StudyAi.AiResult.fail(StudyAi.Failure.UNAVAILABLE, 2_500),
                StudyAi.AiResult.fail(StudyAi.Failure.UNAVAILABLE),
                StudyAi.AiResult.ok(new ClaudeStudyAssistant.Transcript("   ", false), 1_500), // 정리가 비운다
                StudyAi.AiResult.fail(StudyAi.Failure.NO_RESPONSE, 3_500));
        long before = budgetService.spent(now);
        int g = globalUsed();

        int[] used = {1, 1, 2, 2};
        for (int i = 0; i < used.length; i++) {
            int expected = used[i];
            transcribeOne("trchg").andExpect(status().isServiceUnavailable());
            assertThat(usageOf("trchg")).as("%d번째 부름 뒤 TRANSCRIBE used", i + 1)
                    .singleElement().satisfies(row -> assertThat(row.getUsed()).isEqualTo(expected));
            assertThat(globalUsed()).as("%d번째 부름 뒤 전역", i + 1).isEqualTo(g + expected);
        }
        assertThat(budgetService.spent(now) - before).as("넷 모두 월 누적에 든다 — 무응답 추정치 포함").isEqualTo(7_500);
    }

    @Test
    @DisplayName("REQ-09 · 응답 없이 끝난 분석(NO_RESPONSE)은 추정 원가를 월 누적에 더하고 하루 몫은 돌려준다 — 같은 날 다시 할 수 있다")
    void analyze_noResponse_refundsShareButAddsEstimate() throws Exception {
        Instant now = clock.instant();
        given(assistant.isEnabled()).willReturn(true);
        given(assistant.analyzeRecall(any()))
                .willReturn(StudyAi.AiResult.fail(StudyAi.Failure.NO_RESPONSE, 4_500));
        registerWith("antimeout", StudyAiAccess.APPROVED);
        saveRecall("antimeout", "오늘 배운 것");
        long before = budgetService.spent(now);
        int g = globalUsed();

        mockMvc.perform(post(analyzeUrl()).with(user("antimeout")).with(csrf()))
                .andExpect(status().isServiceUnavailable());
        assertThat(budgetService.spent(now) - before).isEqualTo(4_500);
        assertThat(usageOf("antimeout")).singleElement().satisfies(row -> assertThat(row.getUsed()).isZero());
        assertThat(globalUsed()).isEqualTo(g);

        givenAnalysis(new ClaudeStudyAssistant.RecallAnalysis("정리", List.of(), List.of("문제")));
        mockMvc.perform(post(analyzeUrl()).with(user("antimeout")).with(csrf()))
                .andExpect(status().isOk());
    }
}
