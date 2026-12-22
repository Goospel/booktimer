package com.booktimer.email;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mail.MailSendException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;

/**
 * EmailDispatcher 단위 테스트 — EmailSender 위임 + 발송 실패 격리(비동기 스레드라 호출자에 전파 금지).
 *
 * <p>(@Async는 Spring 프록시에서만 적용되므로 직접 생성한 단위 테스트에선 동기 실행 — 위임·격리 로직만 검증.)
 */
@ExtendWith({MockitoExtension.class, OutputCaptureExtension.class})
class EmailDispatcherTest {

    @Mock
    EmailSender emailSender;

    @Test
    void dispatch_delegatesToEmailSender() {
        new EmailDispatcher(emailSender).dispatch("u@example.com", "제목", "<p>본문</p>");

        verify(emailSender).send("u@example.com", "제목", "<p>본문</p>");
    }

    @Test
    void dispatch_isolatesSendFailure() {
        doThrow(new EmailSendException("smtp down", new RuntimeException()))
                .when(emailSender).send(org.mockito.ArgumentMatchers.any(),
                        org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any());

        // 발송 실패가 호출자에게 전파되지 않아야 한다(비동기라 흐름과 분리 — 격리·로그).
        assertThatCode(() -> new EmailDispatcher(emailSender)
                .dispatch("u@example.com", "제목", "<p>본문</p>"))
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("REQ-608 · 비동기 발송 실패 줄에 원인 사슬을 남긴다")
    void dispatch_failure_logsCauseChain(CapturedOutput output) {
        doThrow(new EmailSendException("smtp down", new MailSendException("554 u@example.com")))
                .when(emailSender).send(org.mockito.ArgumentMatchers.any(),
                        org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any());

        new EmailDispatcher(emailSender).dispatch("u@example.com", "제목", "<p>본문</p>");

        assertThat(output.getAll().lines().filter(l -> l.contains("이메일 비동기 발송 실패")))
                .singleElement().satisfies(line -> assertThat(line)
                        .contains("cause=EmailSendException<-MailSendException")
                        .doesNotContain("u@example.com")
                        .doesNotContain("smtp down"));
        // 출력 전체 — 실패 줄에 예외 객체를 넘기면 스택트레이스로 수신자 주소가 샌다.
        assertThat(output.getAll()).doesNotContain("u@example.com");
    }
}
