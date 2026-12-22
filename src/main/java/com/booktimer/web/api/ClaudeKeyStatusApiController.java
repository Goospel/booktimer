package com.booktimer.web.api;

import com.booktimer.writing.ClaudeKeyProbe;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * GET /api/public/status/claude-key — uptime 워크플로가 보는 익명 상태 문(REQ-537).
 * ClaudeKeyProbe가 10분마다 재 둔 결과만 돌려준다 — 이 문은 바깥을 부르지 않는다(익명이라 두드려도 비용 0).
 * 본문은 상태 낱말 하나 — 키 · 응답 코드를 싣지 않는다(health-probe.sh가 실패 본문을 공개 레포 Actions 로그에 찍는다).
 * /actuator/health에 넣지 않는다(REQ-538) — 키가 죽어도 deploy.yml 배포 후 live health · uptime 생존 단계가 빨개지지 않게.
 */
@RestController
public class ClaudeKeyStatusApiController {

    private final ClaudeKeyProbe probe;

    public ClaudeKeyStatusApiController(ClaudeKeyProbe probe) {
        this.probe = probe;
    }

    @GetMapping("/api/public/status/claude-key")
    public ResponseEntity<Map<String, String>> claudeKey() {
        return probe.isDown()
                ? ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of("status", "DOWN"))
                : ResponseEntity.ok(Map.of("status", "UP"));
    }
}
