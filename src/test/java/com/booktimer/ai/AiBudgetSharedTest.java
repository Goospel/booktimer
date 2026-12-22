package com.booktimer.ai;

import com.booktimer.ai.AiPrice.Usage;
import com.booktimer.book.Book;
import com.booktimer.book.BookRepository;
import com.booktimer.book.BookStatus;
import com.booktimer.story.Story;
import com.booktimer.story.StoryRepository;
import com.booktimer.study.ClaudeStudyAssistant;
import com.booktimer.study.ClaudeStudyAssistant.RecallAnalysis;
import com.booktimer.study.StudyAi.AiResult;
import com.booktimer.study.StudyDates;
import com.booktimer.study.StudyRecall;
import com.booktimer.study.StudyRecallService;
import com.booktimer.testsupport.MockedBoundaryTest;
import com.booktimer.user.AppleUserProvisioningService;
import com.booktimer.user.User;
import com.booktimer.user.UserRepository;
import com.booktimer.writing.ClaudeWritingAssistant;
import com.booktimer.writing.ClaudeWritingAssistant.Failure;
import com.booktimer.writing.ClaudeWritingAssistant.Questions;
import com.booktimer.writing.ClaudeWritingAssistant.WritingAiResult;
import com.booktimer.writing.Question;
import com.booktimer.writing.Step;
import com.booktimer.writing.WritingAiService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

/**
 * 두 탭이 월 원가 상한 하나를 나눠 쓴다(2026-12-06 계획 REQ-05).
 *
 * <p>통과하면 확정되는 것: 글쓰기와 공부가 <b>같은 계량기 · 같은 월 행</b>을 본다. 실패하면 배제되는 것: 어느 한쪽이 다른 키 ·
 * 다른 행 · 다른 빈을 보는 구현. 목은 시험마다 리셋되고 기본값이 isEnabled() = false · 나머지 null이라 아래 스텁을 하나라도
 * 빼면 엉뚱한 이유(키 꺼짐 503 · 모델 null)로 빨갛다.
 */
@MockedBoundaryTest
@Transactional
class AiBudgetSharedTest {

    private static final AtomicInteger SEQ = new AtomicInteger();

    @Autowired AppleUserProvisioningService appleUsers;
    @Autowired UserRepository userRepository;
    @Autowired BookRepository bookRepository;
    @Autowired StoryRepository storyRepository;
    @Autowired StudyRecallService recalls;
    @Autowired WritingAiService writingAi;
    @Autowired ClaudeWritingAssistant writingAssistant;
    @Autowired ClaudeStudyAssistant studyAssistant;
    @Autowired AiBudgetService budgetService;
    @Autowired Clock clock;
    @Value("${booktimer.ai.monthly-budget-usd:100}") BigDecimal capUsd;   // 시험 설정엔 키가 없다 — 운영 기본값을 따로 적는다

    private long cap() {
        return capUsd.movePointRight(6).longValueExact();
    }

    /** 글쓰기 AI 동의 + 공부 AI 승인을 둘 다 받은 사용자. */
    private User user() {
        Instant now = clock.instant();
        User u = appleUsers.register("000777.ai.shared." + SEQ.incrementAndGet());
        u.consentToAi(Instant.parse("2026-11-23T00:00:00Z"));
        u.requestStudyAi(now);
        u.approveStudyAi(now);
        return userRepository.saveAndFlush(u);
    }

    /** 재료 쪽지가 있는 책의 빈 쪽지(WritingAiServiceTest.note(u, true, null)과 같다). */
    private Story note(User u) {
        Book book = bookRepository.saveAndFlush(Book.register(u, "데미안", "헤르만 헤세", null, null, null, null, BookStatus.READING));
        storyRepository.saveAndFlush(Story.of(u, "나도 껍질을 깨고 싶었다", book, "paper", "새는 알에서 나오려고 투쟁한다"));
        return storyRepository.saveAndFlush(Story.of(u, "", book, null, "알은 세계다"));
    }

    private void recall(User u) {
        recalls.save(u, StudyDates.today(u, clock), null, "과목", null, "본문", StudyRecall.Source.TEXT);
    }

    @Test
    @DisplayName("REQ-05 · 공부 분석이 상한만큼 쓰면 글쓰기 질문은 호출 전에 503")
    void studyFillsCap_writingBlocked() {
        User u = user();
        Story d = note(u);
        recall(u);
        given(studyAssistant.isEnabled()).willReturn(true);
        given(studyAssistant.model()).willReturn("claude-sonnet-5");
        given(studyAssistant.analyzeRecall(any()))
                .willReturn(AiResult.ok(new RecallAnalysis("정리", List.of(), List.of("문제")), cap()));
        given(writingAssistant.isEnabled()).willReturn(true);
        given(writingAssistant.model()).willReturn("claude-haiku-5-5");
        given(writingAssistant.ask(anyString())).willReturn(new WritingAiResult<>(
                new Questions(List.of(new Question("어떤 투쟁이었나요?", null))), null, new Usage(1_000, 0, 0, 500)));

        recalls.analyze(u, StudyDates.today(u, clock));

        ResponseStatusException e = catchThrowableOfType(ResponseStatusException.class,
                () -> writingAi.run(u, d.getId(), Step.ASK, d.getRevision(), null));
        assertThat(e).as("글쓰기가 막혀야 한다").isNotNull();
        assertThat(e.getStatusCode().value()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE.value());
        assertThat(e.getReason()).contains("이번 달");
        verify(writingAssistant, never()).ask(anyString());
    }

    @Test
    @DisplayName("REQ-05 · 글쓰기 질문이 상한만큼 쓰면 공부 분석은 호출 전에 503")
    void writingFillsCap_studyBlocked() {
        User u = user();
        Story d = note(u);
        recall(u);
        Instant now = clock.instant();
        given(writingAssistant.isEnabled()).willReturn(true);
        given(writingAssistant.model()).willReturn("claude-haiku-5-5");
        // Haiku 단가로 $1,000 — 출발 누적과 무관하게 상한을 넘는다
        given(writingAssistant.ask(anyString()))
                .willReturn(new WritingAiResult<>(null, Failure.REFUSED, new Usage(10_000_000_000L, 0, 0, 0)));
        try {
            writingAi.run(u, d.getId(), Step.ASK, d.getRevision(), null);
        } catch (ResponseStatusException ignored) {
            // 거절 422 — 원가만 남기면 된다
        }
        assertThat(budgetService.spent(now)).as("양성 대조 — 글쓰기가 상한을 채웠다").isGreaterThanOrEqualTo(cap());
        given(studyAssistant.isEnabled()).willReturn(true);
        given(studyAssistant.model()).willReturn("claude-sonnet-5");
        given(studyAssistant.analyzeRecall(any()))
                .willReturn(AiResult.ok(new RecallAnalysis("정리", List.of(), List.of("문제"))));

        ResponseStatusException e = catchThrowableOfType(ResponseStatusException.class,
                () -> recalls.analyze(u, StudyDates.today(u, clock)));
        assertThat(e).as("공부 분석이 막혀야 한다").isNotNull();
        assertThat(e.getStatusCode().value()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE.value());
        assertThat(e.getReason()).contains("이번 달");
        verify(studyAssistant, never()).analyzeRecall(any());
    }
}
