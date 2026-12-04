package com.booktimer.writing;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.health.contributor.HealthContributor;
import org.springframework.boot.health.contributor.ReactiveHealthContributor;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.scheduling.annotation.Scheduled;

import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Claude 키 감시(REQ-530~536) — 로컬 스텁 HTTP 서버로 잰다(실제 API를 부르지 않는다).
 *
 * <p>스텁 기본 규칙 {@link #anthropicLike}는 진짜 Anthropic처럼 「진짜 키에만 200, 그 밖엔 401」로 답하고, 401 메시지는
 * 받은 키를 되울린다. 같은 스텁에 키만 바꿔 틀린 키 → DOWN · 진짜 키 → 조용을 함께 단언한다(대조 한 쌍).
 * 진짜 Anthropic이 틀린 키에 401을 주는 것은 설계 단계에서 실측했다(U-340).
 */
@ExtendWith(OutputCaptureExtension.class)
class ClaudeKeyProbeTest {

    private static final String VALID = "sk-ant-test-VALIDKEY";
    private static final String WRONG = "sk-ant-test-WRONGKEYMARKER";
    private static final String ONE_MODEL = "{\"data\":[{\"type\":\"model\",\"id\":\"claude-test\",\"display_name\":\"Test\","
            + "\"created_at\":\"2026-01-01T00:00:00Z\"}],\"has_more\":false,\"first_id\":\"claude-test\",\"last_id\":\"claude-test\"}";
    private static final String NO_MODEL = "{\"data\":[],\"has_more\":false,\"first_id\":null,\"last_id\":null}";

    private HttpServer server;
    private final AtomicInteger hits = new AtomicInteger();
    private final List<String> requests = new CopyOnWriteArrayList<>();
    private volatile String receivedKey;
    /** 지금 응답 규칙 — 테스트가 바꿔 끼운다(순번표는 쓰지 않는다: OkHttp가 408을 한 번 저절로 다시 보낸다). */
    private volatile Handler now = ClaudeKeyProbeTest::anthropicLike;

    @AfterEach
    void stop() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    @DisplayName("REQ-530 · 틀린 키(401)는 두 번 잇달아면 DOWN이고 한 번은 아직 UP이다")
    void wrongKeyTwiceIsDown(CapturedOutput output) throws Exception {
        ClaudeKeyProbe probe = probe(WRONG);

        probe.check();
        assertThat(probe.isDown()).as("한 번은 아직 UP").isFalse();
        probe.check();
        assertThat(probe.isDown()).isTrue();
        probe.check();
        assertThat(probe.isDown()).isTrue();
        assertThat(count(output, "claude-key-probe DOWN http=401")).isEqualTo(1);
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 402, 403, 404})
    @DisplayName("REQ-530 · 다른 4xx(400 · 402 · 403 · 404)도 두 번 잇달아면 DOWN이다")
    void other4xxTwiceIsDown(int code, CapturedOutput output) throws Exception {
        now = ex -> json(ex, code, error("invalid_request_error"));
        ClaudeKeyProbe probe = probe(VALID);

        probe.check();
        assertThat(probe.isDown()).isFalse();
        probe.check();
        assertThat(probe.isDown()).isTrue();
        assertThat(output.getAll()).contains("claude-key-probe DOWN http=" + code);
    }

    @Test
    @DisplayName("REQ-530 · 200인데 모델 목록이 비면 거절로 센다")
    void emptyListIsRejection(CapturedOutput output) throws Exception {
        now = ex -> json(ex, 200, NO_MODEL);
        ClaudeKeyProbe probe = probe(VALID);

        probe.check();
        probe.check();
        assertThat(probe.isDown()).isTrue();
        assertThat(output.getAll()).contains("claude-key-probe DOWN empty");
    }

    @Test
    @DisplayName("REQ-531 · 진짜 키는 세 번 재도 UP이고 claude-key-probe UP을 한 번만 남긴다")
    void validKeyStaysQuiet(CapturedOutput output) throws Exception {
        ClaudeKeyProbe probe = probe(VALID);

        for (int i = 0; i < 3; i++) {
            probe.check();
            assertThat(probe.isDown()).isFalse();
        }
        assertThat(receivedKey).as("양성 대조 — 키가 x-api-key로 실제로 실렸다").isEqualTo(VALID);
        assertThat(count(output, "claude-key-probe UP")).isEqualTo(1);
        assertThat(output.getAll()).doesNotContain("claude-key-probe fail", "claude-key-probe hold", "claude-key-probe DOWN");
    }

    @ParameterizedTest
    @ValueSource(ints = {500, 503, 529, 429, 408})
    @DisplayName("REQ-532 · 보류 코드(500 · 503 · 529 · 429 · 408)는 상태와 잇단 거절 수를 바꾸지 않는다")
    void holdCodesChangeNothing(int code) throws Exception {
        Handler hold = ex -> json(ex, code, error("overloaded_error"));
        Handler reject = ex -> json(ex, 401, error("authentication_error"));
        ClaudeKeyProbe probe = probe(VALID);

        now = reject;
        probe.check();
        now = hold;
        probe.check();
        assertThat(probe.isDown()).as("보류는 거절로 세지 않는다").isFalse();
        now = reject;
        probe.check();
        assertThat(probe.isDown()).as("보류는 잇단 거절 수를 지우지 않는다").isTrue();
        now = hold;
        probe.check();
        assertThat(probe.isDown()).as("보류는 회복으로 치지 않는다").isTrue();
    }

    @Test
    @DisplayName("REQ-532 · 응답이 없으면(시간 초과) 상태와 잇단 거절 수를 바꾸지 않는다")
    void noResponseChangesNothing() throws Exception {
        Handler reject = ex -> json(ex, 401, error("authentication_error"));
        ClaudeKeyProbe probe = probe(VALID, Duration.ofMillis(800));

        now = reject;
        probe.check();
        now = ex -> {
            try {
                Thread.sleep(5_000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        };
        probe.check();
        assertThat(probe.isDown()).isFalse();
        now = reject;
        probe.check();
        assertThat(probe.isDown()).isTrue();
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   ", "not-configured"})
    @DisplayName("REQ-533 · 키가 없으면 첫 점검에 바로 DOWN이고 나가지 않는다")
    void noKeyIsDownAtOnce(String key, CapturedOutput output) throws Exception {
        ClaudeKeyProbe probe = probe(key);

        probe.check();
        assertThat(probe.isDown()).isTrue();
        probe.check();
        assertThat(probe.isDown()).isTrue();
        assertThat(hits.get()).isZero();
        assertThat(count(output, "claude-key-probe DOWN no-key")).isEqualTo(1);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "sk-ant-test-" + (char) 0x200B + "SECRETX",   // 폭 없는 공백
            "sk-ant-test-" + (char) 0x2026 + "SECRETX",   // 말줄임표
            "sk-ant-test-" + (char) 0x0A + "SECRETX",     // 줄바꿈
            "sk-ant-test-" + (char) 0x7F + "SECRETX"      // DEL — 선검사 경계(0x7e) 바로 위
    })
    @DisplayName("REQ-533 · 키에 헤더에 못 싣는 글자가 섞이면 바로 DOWN이고 나가지 않는다")
    void badCharKeyIsDownAtOnce(String key, CapturedOutput output) throws Exception {
        ClaudeKeyProbe probe = probe(key);

        probe.check();
        assertThat(probe.isDown()).isTrue();
        probe.check();
        assertThat(probe.isDown()).isTrue();
        assertThat(hits.get()).isZero();
        assertThat(count(output, "claude-key-probe DOWN bad-key")).isEqualTo(1);
        assertThat(output.getAll()).doesNotContain("SECRETX");
    }

    @Test
    @DisplayName("REQ-534 · DOWN 뒤 한 번 성공하면 UP으로 돌아오고 잇단 거절 수도 0부터다")
    void recoversAfterSuccess(CapturedOutput output) throws Exception {
        Handler reject = ex -> json(ex, 401, error("authentication_error"));
        ClaudeKeyProbe probe = probe(VALID);

        now = reject;
        probe.check();
        probe.check();
        assertThat(probe.isDown()).isTrue();
        now = ex -> json(ex, 200, ONE_MODEL);
        probe.check();
        assertThat(probe.isDown()).isFalse();
        String all = output.getAll();
        assertThat(all.lastIndexOf("claude-key-probe UP")).as("UP 줄이 DOWN 줄 뒤에")
                .isGreaterThan(all.indexOf("claude-key-probe DOWN"));
        assertThat(all.indexOf("claude-key-probe DOWN")).isNotNegative();
        now = reject;
        probe.check();
        assertThat(probe.isDown()).as("잇단 거절 수가 0부터 다시").isFalse();
        probe.check();
        assertThat(probe.isDown()).isTrue();
    }

    @Test
    @DisplayName("REQ-535 · 점검 한 번은 GET /v1/models 한 번뿐이다(재시도 0)")
    void oneRequestPerCheck() throws Exception {
        ClaudeKeyProbe probe = probe(VALID);

        probe.check();
        assertThat(hits.get()).isEqualTo(1);
        assertThat(requests).containsExactly("GET /v1/models");

        now = ex -> json(ex, 500, error("api_error"));
        probe.check();
        assertThat(hits.get()).as("5xx도 재시도하지 않는다").isEqualTo(2);
    }

    @Test
    @DisplayName("REQ-535 · 10분마다 돌고 첫 회는 속성으로 민다(기본 1분)")
    void scheduledEveryTenMinutes() throws Exception {
        Scheduled s = ClaudeKeyProbe.class.getMethod("check").getAnnotation(Scheduled.class);

        assertThat(s).isNotNull();
        assertThat(s.fixedDelay()).isEqualTo(600_000L);
        assertThat(s.initialDelayString()).isEqualTo("${booktimer.claude.probe.initial-delay-ms:60000}");
    }

    @Test
    @DisplayName("REQ-538 · 감시 자신은 health 기여자가 아니다(키가 죽어도 /actuator/health는 그대로)")
    void probeIsNotHealthContributor() {
        // 컨트롤러 시험의 감시는 목이라 「감시가 HealthIndicator가 되는」 회귀를 못 잡는다 — 타입으로 잠근다
        assertThat(HealthContributor.class.isAssignableFrom(ClaudeKeyProbe.class)).isFalse();
        assertThat(ReactiveHealthContributor.class.isAssignableFrom(ClaudeKeyProbe.class)).isFalse();
    }

    @Test
    @DisplayName("REQ-536 · 거절 응답이 키를 되울려도 로그에 키가 없다")
    void keyNeverLogged(CapturedOutput output) throws Exception {
        ClaudeKeyProbe probe = probe(WRONG);

        probe.check();
        probe.check();
        assertThat(output.getAll()).as("양성 대조 — 로그가 실제로 잡혔다").contains("claude-key-probe DOWN http=401");
        assertThat(output.getAll()).doesNotContain(WRONG);
    }

    // ── 스텁 ────────────────────────────────────────────────────────────────

    private interface Handler {
        void handle(HttpExchange ex) throws IOException;
    }

    private ClaudeKeyProbe probe(String key) throws IOException {
        return probe(key, Duration.ofSeconds(10));
    }

    private ClaudeKeyProbe probe(String key, Duration timeout) throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(Executors.newCachedThreadPool());
        server.createContext("/", ex -> {
            try (InputStream in = ex.getRequestBody()) {
                in.readAllBytes();
            }
            hits.incrementAndGet();
            requests.add(ex.getRequestMethod() + " " + ex.getRequestURI().getPath());
            receivedKey = ex.getRequestHeaders().getFirst("x-api-key");
            now.handle(ex);
        });
        server.start();
        return new ClaudeKeyProbe(key, "http://127.0.0.1:" + server.getAddress().getPort(), timeout);
    }

    /** 진짜 Anthropic처럼 — 진짜 키에만 200 + 모델 1건, 그 밖엔 401(메시지가 받은 키를 되울린다 — REQ-536). */
    private static void anthropicLike(HttpExchange ex) throws IOException {
        String key = ex.getRequestHeaders().getFirst("x-api-key");
        if (VALID.equals(key)) {
            json(ex, 200, ONE_MODEL);
        } else {
            json(ex, 401, "{\"type\":\"error\",\"error\":{\"type\":\"authentication_error\",\"message\":\"invalid x-api-key "
                    + key + "\"}}");
        }
    }

    private static String error(String type) {
        return "{\"type\":\"error\",\"error\":{\"type\":\"" + type + "\",\"message\":\"stub\"}}";
    }

    private static void json(HttpExchange ex, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json");
        ex.sendResponseHeaders(status, bytes.length);
        ex.getResponseBody().write(bytes);
        ex.close();
    }

    private static int count(CapturedOutput output, String needle) {
        String all = output.getAll();
        int n = 0;
        for (int i = all.indexOf(needle); i >= 0; i = all.indexOf(needle, i + needle.length())) {
            n++;
        }
        return n;
    }
}
