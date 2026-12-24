package com.booktimer.security;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Collections;

import static org.assertj.core.api.Assertions.assertThat;

/** 세션 저장소는 바뀐 속성만 따로 저장한다 — 같은 세션의 두 요청이 겹쳐 속성이 섞였을 때의 {@link GoogleFreshStart}. */
class GoogleFreshStartSessionTest {

    private final GoogleFreshStart freshStart =
            new GoogleFreshStart(Clock.fixed(Instant.parse("2026-12-24T00:00:00Z"), ZoneOffset.UTC));

    @AfterEach
    void cleanUp() {
        RequestContextHolder.resetRequestAttributes();
    }

    private MockHttpSession use(MockHttpSession session) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(session);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        return session;
    }

    @Test
    @DisplayName("REQ-06 · 확인과 다른 구글 계정의 멈춤이 겹쳐 저장돼도 확인은 누른 계정에만 통한다")
    void overlappingRequestsDoNotMoveConfirmation() {
        MockHttpSession confirmed = use(new MockHttpSession());
        freshStart.hold("sub-a", "a");
        assertThat(freshStart.confirm()).isTrue();

        MockHttpSession merged = use(new MockHttpSession());
        freshStart.hold("sub-b", "b");
        for (String name : Collections.list(confirmed.getAttributeNames())) {
            if (merged.getAttribute(name) == null) {
                merged.setAttribute(name, confirmed.getAttribute(name)); // 확인 요청이 새로 쓴 속성만 얹힌다
            }
        }

        assertThat(freshStart.consumeConfirmed("sub-b")).isFalse();
        use(confirmed);
        assertThat(freshStart.consumeConfirmed("sub-a")).isTrue(); // 양성 대조
    }
}
