package com.booktimer.web.api;

import com.booktimer.testsupport.MockedBoundaryTest;
import com.booktimer.writing.ClaudeKeyProbe;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * GET /api/public/status/claude-key — uptime 워크플로가 보는 익명 상태 문(REQ-537 · 538).
 *
 * <p>감시는 공유 세계의 목이다(MockedBoundaryTest) — 판정 자체는 ClaudeKeyProbeTest가 스텁 서버로 잰다.
 * 본문은 글자 그대로 비교한다 — {@code health-probe.sh}가 {@code "status":"UP"}를 글자로 찾는다.
 */
@MockedBoundaryTest
class ClaudeKeyStatusApiControllerTest {

    @Autowired MockMvc mockMvc;
    @Autowired ClaudeKeyProbe probe;

    @Test
    @DisplayName("REQ-537 · 로그인 없이 200 {\"status\":\"UP\"} — 문은 감시를 다시 부르지 않는다")
    void upWithoutLogin() throws Exception {
        mockMvc.perform(get("/api/public/status/claude-key"))
                .andExpect(status().isOk())
                .andExpect(content().string("{\"status\":\"UP\"}"));
        verify(probe, never()).check();
    }

    @Test
    @DisplayName("REQ-537 · DOWN이면 503 {\"status\":\"DOWN\"}")
    void downIs503() throws Exception {
        when(probe.isDown()).thenReturn(true);

        mockMvc.perform(get("/api/public/status/claude-key"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(content().string("{\"status\":\"DOWN\"}"));
    }

    @Test
    @DisplayName("REQ-538 · 키가 DOWN이어도 /actuator/health는 200이다")
    void healthIgnoresKey() throws Exception {
        when(probe.isDown()).thenReturn(true);

        mockMvc.perform(get("/api/public/status/claude-key"))
                .andExpect(status().isServiceUnavailable());   // 양성 대조 — DOWN이 실제로 걸렸다
        mockMvc.perform(get("/actuator/health"))
                .andExpect(status().isOk());
    }
}
