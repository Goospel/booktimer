package com.booktimer.web;

import ch.qos.logback.classic.Level;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.DispatcherServlet;

import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 요청 ID · 5xx 상태 줄(REQ-610 · 612 · 614) — 순수 단위(목 요청 · 람다 체인 · 출력 캡처).
 * 순수 단위 시험은 Boot 로깅이 아직 초기화되지 않은 JVM에서 돌 수 있다(Logback 기본 = DEBUG) —
 * 그래서 「값이 없다」 단언은 우리 줄(머리 {@code http })에만 건다. 4xx를 보는 시험은 이 로거 등급을 못 박는다.
 */
@ExtendWith(OutputCaptureExtension.class)
class RequestIdFilterTest {

    private static final String HEX16 = "[0-9a-f]{16}";

    /** 이 필터 로거의 등급 — 순수 단위 JVM은 Logback 기본 DEBUG, Boot 초기화 뒤엔 INFO라 4xx를 보는 시험은 등급을 못 박는다(REQ-614). */
    private static final ch.qos.logback.classic.Logger FILTER_LOG =
            (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(RequestIdFilter.class);

    private final RequestIdFilter filter = new RequestIdFilter();

    @AfterEach
    void restoreLevel() {
        FILTER_LOG.setLevel(null); // 상위 로거를 따르게 되돌린다(시험 설정엔 이 로거 등급이 없다)
    }

    private MockHttpServletResponse run(MockHttpServletRequest request, FilterChain chain) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        filter.doFilter(request, response, chain);
        return response;
    }

    private MockHttpServletResponse runStatus(String method, String uri, int status) throws Exception {
        return run(new MockHttpServletRequest(method, uri), (req, res) -> ((MockHttpServletResponse) res).setStatus(status));
    }

    /** 우리 상태 줄만 — 머리 「http 」 뒤에 상태 코드. */
    private static List<String> statusLines(CapturedOutput output) {
        return Arrays.stream(output.getAll().split("\\R")).filter(l -> l.matches(".*\\bhttp [0-9]{3} .*")).toList();
    }

    @Test
    @DisplayName("REQ-610 · 16자 소문자 hex 헤더를 싣고 요청마다 다르다")
    void headerIsHexAndDistinct() throws Exception {
        String a = runStatus("GET", "/a", 200).getHeader("X-Request-Id");
        String b = runStatus("GET", "/a", 200).getHeader("X-Request-Id");
        assertThat(a).matches(HEX16);
        assertThat(b).matches(HEX16);
        assertThat(a).isNotEqualTo(b);
    }

    @Test
    @DisplayName("REQ-610 · 들어온 X-Request-Id는 쓰지 않는다(헤더는 새 16자 hex)")
    void ignoresIncomingId() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/a");
        request.addHeader("X-Request-Id", "0123456789abcdef");
        AtomicReference<String> inChain = new AtomicReference<>();
        String header = run(request, (req, res) -> inChain.set(MDC.get("requestId"))).getHeader("X-Request-Id");
        assertThat(header).matches(HEX16).isNotEqualTo("0123456789abcdef");
        assertThat(inChain.get()).isEqualTo(header);
    }

    @Test
    @DisplayName("REQ-610 · 체인 안에서는 MDC에 있고 끝나면 지운다")
    void mdcInsideChainOnly() throws Exception {
        AtomicReference<String> inChain = new AtomicReference<>();
        String header = run(new MockHttpServletRequest("GET", "/a"), (req, res) -> inChain.set(MDC.get("requestId")))
                .getHeader("X-Request-Id");
        assertThat(inChain.get()).isNotNull().isEqualTo(header);
        assertThat(MDC.get("requestId")).isNull();
    }

    @Test
    @DisplayName("REQ-610 · 체인이 던져도 MDC를 지운다")
    void mdcClearedWhenChainThrows() {
        AtomicReference<String> inChain = new AtomicReference<>();
        MockHttpServletResponse response = new MockHttpServletResponse();
        assertThatThrownBy(() -> filter.doFilter(new MockHttpServletRequest("GET", "/a"), response, (req, res) -> {
            inChain.set(MDC.get("requestId"));
            throw new IllegalStateException("boom");
        })).isInstanceOf(IllegalStateException.class);
        assertThat(inChain.get()).isNotNull().isEqualTo(response.getHeader("X-Request-Id"));
        assertThat(MDC.get("requestId")).isNull();
    }

    @Test
    @DisplayName("REQ-612 · 5xx는 WARN 상태 줄을 남기고 쿼리는 남기지 않는다")
    void serverErrorWarnsWithoutQuery(CapturedOutput output) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/x");
        request.setQueryString("token=SECRET-Q");
        run(request, (req, res) -> ((MockHttpServletResponse) res).setStatus(503));
        List<String> lines = statusLines(output);
        assertThat(lines).hasSize(1);
        assertThat(lines.get(0)).contains("WARN").containsPattern("http 503 GET /api/x [0-9]+ms").doesNotContain("SECRET-Q");
    }

    @Test
    @DisplayName("REQ-612 · 체인이 던지면 500과 원인을 적고 예외는 그대로 던진다")
    void thrownIs500WithCause(CapturedOutput output) {
        IllegalStateException boom = new IllegalStateException("SECRET-MSG");
        assertThatThrownBy(() -> run(new MockHttpServletRequest("POST", "/api/y"), (req, res) -> {
            throw boom;
        })).isSameAs(boom);
        List<String> lines = statusLines(output);
        assertThat(lines).hasSize(1);
        assertThat(lines.get(0)).contains("WARN").contains("http 500 POST /api/y ").contains("cause=IllegalStateException")
                .doesNotContain("SECRET-MSG");
    }

    @Test
    @DisplayName("REQ-612 · /actuator와 공개 상태 경로의 5xx는 줄을 남기지 않는다(같은 시험의 다른 경로 503은 남는다)")
    void quietPaths(CapturedOutput output) throws Exception {
        runStatus("GET", "/actuator/health", 503);
        runStatus("GET", "/api/public/status/book-search", 503);
        runStatus("GET", "/actuatorX/boom", 503); // 접두만 같은 남의 경로는 남는다
        runStatus("GET", "/api/study/x", 503);
        assertThat(statusLines(output)).satisfiesExactly(
                l -> assertThat(l).contains("http 503 GET /actuatorX/boom "),
                l -> assertThat(l).contains("http 503 GET /api/study/x "));
    }

    @Test
    @DisplayName("REQ-612 · INFO(운영 기본)면 4xx와 2xx는 상태 줄이 없다(같은 시험의 503은 남는다)")
    void noLineBelow500(CapturedOutput output) throws Exception {
        FILTER_LOG.setLevel(Level.INFO);
        runStatus("GET", "/a404", 404);
        runStatus("GET", "/a200", 200);
        runStatus("GET", "/a503", 503);
        assertThat(statusLines(output)).singleElement().asString().contains("http 503 GET /a503 ");
    }

    @Test
    @DisplayName("REQ-614 · DEBUG면 4xx는 DEBUG 상태 줄을 남기고 2xx는 남기지 않는다(같은 시험의 503은 WARN)")
    void clientErrorIsDebugLine(CapturedOutput output) throws Exception {
        FILTER_LOG.setLevel(Level.DEBUG);
        runStatus("GET", "/a404", 404);
        runStatus("GET", "/a200", 200);
        runStatus("GET", "/a302", 302); // 3xx(로그인 리다이렉트 · PRG)는 남기지 않는다 — 아래 경계
        runStatus("GET", "/a503", 503);
        assertThat(statusLines(output)).satisfiesExactly(
                l -> assertThat(l).contains("DEBUG").contains("http 404 GET /a404 "),
                l -> assertThat(l).contains("WARN").contains("http 503 GET /a503 "));
    }

    @Test
    @DisplayName("REQ-612 · EXCEPTION_ATTRIBUTE의 원인과 사유를 싣는다")
    void handledExceptionCauseAndReason(CapturedOutput output) throws Exception {
        run(new MockHttpServletRequest("POST", "/api/ai"), (req, res) -> {
            req.setAttribute(DispatcherServlet.EXCEPTION_ATTRIBUTE,
                    new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "ai-off"));
            ((MockHttpServletResponse) res).setStatus(503);
        });
        assertThat(statusLines(output)).singleElement().asString()
                .containsPattern("http 503 POST /api/ai [0-9]+ms cause=ResponseStatusException reason=ai-off");
    }

    @Test
    @DisplayName("REQ-612 · 경로의 ; 꼬리를 뗀다")
    void stripsPathParameters(CapturedOutput output) throws Exception {
        assertThat(RequestIdFilter.loggablePath("/a;jsessionid=SECRET")).isEqualTo("/a");
        assertThat(RequestIdFilter.loggablePath("/a/b")).isEqualTo("/a/b");
        runStatus("GET", "/api/z;jsessionid=SECRET-S", 503);
        assertThat(statusLines(output)).singleElement().asString().contains("http 503 GET /api/z ").doesNotContain("SECRET-S");
    }
}
