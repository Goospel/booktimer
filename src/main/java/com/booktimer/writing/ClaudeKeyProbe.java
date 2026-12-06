package com.booktimer.writing;

import com.anthropic.client.AnthropicClient;
import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.anthropic.errors.AnthropicIoException;
import com.anthropic.errors.AnthropicServiceException;
import com.anthropic.models.models.ModelListParams;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * Claude API 키 감시 — 10분마다 과금 없는 GET /v1/models로 운영 키가 받아들여지는지 재 둔다(REQ-530~536).
 * 두 어댑터(글쓰기 · 공부)가 같은 키를 쓴다. 2026-09-03부터 약 3개월 키가 401이었는데 어댑터가 warn 뒤 폴백만 해서
 * 아무도 몰랐다(T-281) — 실사용자가 거의 없어 사용자 경로 실패로는 영영 안 운다.
 * 판정: 성공 = 200 + 모델 1건 이상 · 보류(상태 · 잇단 횟수 그대로) = 5xx · 408 · 429 · 연결 실패 · 시간 초과 ·
 * 거절 = 그 밖 전부(두 번 잇달아면 DOWN) · 키가 없거나 헤더에 못 싣는 글자면 부르지 않고 바로 DOWN.
 * 로그는 ASCII 고정 낱말 · 상태 코드 · 예외 이름만 — 키 · 응답 본문 · 예외 메시지를 싣지 않는다(SSM으로 읽을 때 T-186도 피한다).
 * /actuator/health에 넣지 않는다 — 상태 문(ClaudeKeyStatusApiController) 주석 참고.
 */
@Component
public class ClaudeKeyProbe {

    private static final Logger log = LoggerFactory.getLogger(ClaudeKeyProbe.class);
    private static final String NOT_CONFIGURED = "not-configured";
    private static final ModelListParams ONE = ModelListParams.builder().limit(1L).build();

    /** 키를 필드로 들지 않는다(두 어댑터와 같은 규칙). 부를 수 없으면 null. */
    private final AnthropicClient client;
    /** client가 null인 까닭 — "no-key" · "bad-key". */
    private final String off;
    private int failures;            // 잇단 거절 수 — 스케줄러 스레드만 만진다
    private boolean everOk;          // 기동 뒤 첫 성공을 한 번 남긴다(운영 확인 U-342의 증거)
    private volatile boolean down;   // 기동 직후는 UP(첫 점검 전 오탐 방지)

    @Autowired
    public ClaudeKeyProbe(@Value("${booktimer.claude.api-key:not-configured}") String apiKey) {
        this(apiKey, null, Duration.ofSeconds(10));
    }

    /** 스텁 HTTP 서버 실측용 — baseUrl · 시간 초과만 바꾼다. */
    ClaudeKeyProbe(String apiKey, String baseUrl, Duration timeout) {
        if (apiKey == null || apiKey.isBlank() || NOT_CONFIGURED.equals(apiKey)) {
            client = null;
            off = "no-key";
        } else if (!apiKey.chars().allMatch(c -> c == '\t' || (c >= 0x20 && c <= 0x7e))) {
            // OkHttp가 거부할 글자(붙여넣기 실수) — 그 예외 메시지엔 x-api-key 값이 그대로 실린다(민감 헤더 목록 밖)
            client = null;
            off = "bad-key";
        } else {
            AnthropicOkHttpClient.Builder b = AnthropicOkHttpClient.builder()
                    .apiKey(apiKey)
                    .timeout(timeout)
                    .maxRetries(0); // 다음 점검(10분 뒤)이 재시도다 — 하나뿐인 스케줄러 스레드를 오래 잡지 않는다
            if (baseUrl != null) {
                b.baseUrl(baseUrl);
            }
            client = b.build();
            off = null;
        }
    }

    // 테스트 컨텍스트는 첫 회를 하루 뒤로 민다(src/test/resources) — 판정은 ClaudeKeyProbeTest가 check()를 직접 불러 잰다.
    @Scheduled(initialDelayString = "${booktimer.claude.probe.initial-delay-ms:60000}", fixedDelay = 600_000)
    public void check() {
        boolean wasDown = down;
        if (client == null) {
            down = true;
            if (!wasDown) {
                log.warn("claude-key-probe DOWN {}", off);
            }
            return;
        }
        String reason;
        try {
            if (!client.models().list(ONE).data().isEmpty()) {
                failures = 0;
                down = false;
                if (wasDown || !everOk) {
                    log.info("claude-key-probe UP");
                }
                everOk = true;
                return;
            }
            reason = "empty";
        } catch (AnthropicServiceException e) {
            int status = e.statusCode();
            if (status >= 500 || status == 408 || status == 429) {   // 지나가는 일 — 사람이 손댈 수 없다
                log.warn("claude-key-probe hold http={}", status);
                return;
            }
            reason = "http=" + status;
        } catch (AnthropicIoException e) {                            // 닿지 못했다(연결 · 시간 초과)
            log.warn("claude-key-probe hold io");
            return;
        } catch (RuntimeException e) {
            reason = e.getClass().getSimpleName();   // 메시지는 남기지 않는다 — 키 · 응답 원문이 실릴 수 있다
        }
        failures++;
        log.warn("claude-key-probe fail {}", reason);
        if (failures >= 2 && !wasDown) {
            down = true;
            log.error("claude-key-probe DOWN {}", reason);
        }
    }

    public boolean isDown() {
        return down;
    }
}
