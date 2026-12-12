package com.booktimer.web;

import com.booktimer.common.LogCause;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.slf4j.event.Level;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.DispatcherServlet;

import java.io.IOException;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.ThreadLocalRandom;

/**
 * 요청 ID(REQ-610 · 612) — 요청마다 16자 hex를 만들어 MDC {@code requestId}와 응답 헤더 {@code X-Request-Id}에 둔다.
 * 로그 패턴({@code logging.pattern.correlation})이 줄마다 [id]를 찍어 한 요청의 줄을 grep 한 번으로 모은다.
 * 들어온 X-Request-Id는 쓰지 않는다(위조 · 로그 주입) — 늘 새로 만든다.
 *
 * <p>상태 줄: 5xx(와 체인을 뚫은 예외 = 500)만 WARN. 4xx는 같은 꼴의 DEBUG 줄(REQ-614) — 로컬 bootRun만 이 로거를
 * DEBUG로 켜고(build.gradle), 운영 · 시험은 INFO라 없다. 경로는 쿼리 없는 getRequestURI에서 {@code ;} 꼬리까지 뗀다.
 * 사유는 {@link ResponseStatusException#getReason()} — 사용자에게도 가는 우리 문구다(2026-12-09 5xx 사유 전수 = 상수).
 * shortcut: async 디스패치와 error 디스패치(sendError 뒤 /error 렌더)는 MDC 밖이다 — 비동기 MVC가 생기면 넓힌다.
 */
public class RequestIdFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(RequestIdFilter.class);
    static final String HEADER = "X-Request-Id";
    static final String MDC_KEY = "requestId";
    /** 상태 줄을 남기지 않는 경로 — 헬스 프로브 503(기동 · 종료 중), 그리고 탐지기가 DOWN을 자기 줄로 이미 남기는
     *  비로그인 · 한도 없는 상태 문(BookSearchProbe · ClaudeKeyProbe — 퍼부으면 WARN 홍수가 그 시각의 증거를 밀어낸다). */
    private static final List<String> QUIET = List.of("/actuator/", "/api/public/status/");

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String id = HexFormat.of().toHexDigits(ThreadLocalRandom.current().nextLong());
        MDC.put(MDC_KEY, id);
        response.setHeader(HEADER, id);
        long start = System.nanoTime();
        Throwable thrown = null;
        try {
            chain.doFilter(request, response);
        } catch (Throwable e) { // 기록만 하고 그대로 던진다(precise rethrow)
            thrown = e;
            throw e;
        } finally {
            try {
                Object handled = request.getAttribute(DispatcherServlet.EXCEPTION_ATTRIBUTE); // 지역 처리기가 처리한 예외(3.3 실측)
                logStatus(request, thrown != null ? 500 : response.getStatus(), thrown != null ? thrown : handled,
                        (System.nanoTime() - start) / 1_000_000);
            } finally {
                MDC.remove(MDC_KEY);
            }
        }
    }

    private static void logStatus(HttpServletRequest request, int status, Object ex, long ms) {
        if (status < 400 || status < 500 && !log.isDebugEnabled()) return; // 4xx는 DEBUG일 때만 — 로컬 bootRun이 켠다(REQ-614), 운영은 INFO라 없다
        String uri = request.getRequestURI();
        String ctx = request.getContextPath(); // ForwardedHeaderFilter가 클라이언트의 X-Forwarded-Prefix를 여기 둔다 — 떼어야 위조 · 숨김이 안 된다
        String path = loggablePath(uri.startsWith(ctx) ? uri.substring(ctx.length()) : uri);
        if (QUIET.stream().anyMatch(path::startsWith)) return;
        String cause = ex instanceof Throwable t ? " cause=" + LogCause.of(t) : "";
        String reason = ex instanceof ResponseStatusException r && r.getReason() != null ? " reason=" + r.getReason() : "";
        log.atLevel(status < 500 ? Level.DEBUG : Level.WARN).log("http {} {} {} {}ms{}{}", status, request.getMethod(), path, ms, cause, reason);
    }

    /** getRequestURI에는 쿼리가 없다. ;jsessionid 같은 경로 매개변수 꼬리만 뗀다. */
    static String loggablePath(String uri) {
        int semi = uri.indexOf(';');
        return semi < 0 ? uri : uri.substring(0, semi);
    }
}
