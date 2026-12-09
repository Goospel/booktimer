package com.booktimer.web;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 요청 ID 배선(REQ-610 · 611) — 실제 필터 등록과 로그 패턴. 애너테이션 넷은 {@code GlobalExceptionHandlerTest}와 똑같다
 * (캐시된 컨텍스트를 다시 쓴다 — 컨텍스트 예산 16).
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@ExtendWith(OutputCaptureExtension.class)
class RequestIdWiringTest {

    /** GlobalExceptionHandler catch-all의 error 로그 문구 — 소스에 따옴표째 있는 리터럴이다. */
    private static final String UNHANDLED_LOG = "처리되지 않은 예외";

    @Autowired
    private MockMvc mockMvc;

    @Test
    @DisplayName("REQ-610 · 실제 응답에 X-Request-Id가 실린다")
    void responseCarriesRequestId() throws Exception {
        String id = mockMvc.perform(get("/login")).andExpect(status().isOk())
                .andReturn().getResponse().getHeader("X-Request-Id");
        assertThat(id).matches("[0-9a-f]{16}");
    }

    @Test
    @DisplayName("REQ-610 · 보안 체인이 막은 응답(401)에도 X-Request-Id가 실린다 — 필터가 보안 체인 앞에 선다")
    void securityRejectedResponseCarriesRequestId() throws Exception {
        String id = mockMvc.perform(get("/api/toss/me")).andExpect(status().isUnauthorized())
                .andReturn().getResponse().getHeader("X-Request-Id");
        assertThat(id).matches("[0-9a-f]{16}");
    }

    @Test
    @DisplayName("REQ-611 · 요청 안의 로그 줄에 [요청ID]가 찍힌다")
    void logLinesCarryRequestId(CapturedOutput output) throws Exception {
        // 인증 주체는 있으나 DB에 미등록 → DashboardController가 던지고 전역 처리기가 ERROR 줄을 남긴다
        String id = mockMvc.perform(get("/").with(user("ghost@booktimer.com")))
                .andExpect(status().isInternalServerError())
                .andReturn().getResponse().getHeader("X-Request-Id");
        assertThat(id).matches("[0-9a-f]{16}");
        assertThat(Arrays.stream(output.getAll().split("\\R")).filter(l -> l.contains(UNHANDLED_LOG)))
                .isNotEmpty()
                .allSatisfy(l -> assertThat(l).contains("[" + id + "] "));
    }
}
