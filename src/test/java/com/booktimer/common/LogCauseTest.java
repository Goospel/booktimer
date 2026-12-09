package com.booktimer.common;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.HttpClientErrorException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

/** 로그 「원인」 = 예외 클래스 사슬만 — 메시지에 섞여 오는 키 · 주소가 로그로 새지 않게(REQ-605). */
class LogCauseTest {

    @Test
    @DisplayName("REQ-605 · 메시지 없이 클래스 사슬만 남긴다")
    void chainWithoutMessages() {
        String cause = LogCause.of(new IllegalStateException("SECRET-KEY-1", new IOException("a@b.com")));

        assertThat(cause).isEqualTo("IllegalStateException<-IOException");
        assertThat(cause).doesNotContain("SECRET-KEY-1").doesNotContain("a@b.com");
    }

    @Test
    @DisplayName("REQ-605 · 중첩 클래스의 $와 HTTP 상태를 남긴다")
    void nestedClassAndHttpStatus() {
        HttpClientErrorException badRequest = HttpClientErrorException.create(HttpStatus.BAD_REQUEST, "Bad Request",
                new HttpHeaders(), "SECRET-BODY".getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8);

        String cause = LogCause.of(new IllegalStateException("x", badRequest));

        assertThat(cause).isEqualTo("IllegalStateException<-HttpClientErrorException$BadRequest http=400");
    }

    @Test
    @DisplayName("REQ-605 · 4단을 넘으면 <-...로 끊는다")
    void truncatesAfterFourLevels() {
        Throwable fifth = new ArithmeticException();
        Throwable chain = new IllegalStateException(new IllegalArgumentException(
                new IOException(new RuntimeException(fifth))));

        assertThat(LogCause.of(chain))
                .isEqualTo("IllegalStateException<-IllegalArgumentException<-IOException<-RuntimeException<-...");
    }

    @Test
    @DisplayName("REQ-605 · null은 빈 문자열")
    void nullIsEmpty() {
        assertThat(LogCause.of(null)).isEmpty();
        assertThat(LogCause.of(new IOException())).isEqualTo("IOException"); // 짝 — 빈 몸통이면 여기서 빨갛다
    }

    @Test
    @DisplayName("REQ-605 · 순환 사슬에서 멈춘다")
    void stopsOnCyclicChain() {
        IllegalStateException a = new IllegalStateException();
        IllegalArgumentException b = new IllegalArgumentException(a);
        a.initCause(b);

        assertThat(LogCause.of(a))
                .isEqualTo("IllegalStateException<-IllegalArgumentException<-IllegalStateException<-IllegalArgumentException<-...");
    }
}
