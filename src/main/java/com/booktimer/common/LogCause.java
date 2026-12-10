package com.booktimer.common;

import org.springframework.web.client.RestClientResponseException;

/**
 * 로그에 남길 「원인」 — 예외 클래스 사슬만(REQ-605). 메시지는 싣지 않는다: 외부 라이브러리 메시지에
 * 키 · 주소가 섞여 온다(#1437 — OkHttp 메시지에 Claude 키). 사슬만으로 인증 실패 · 연결 실패 · 4xx/5xx를 가른다.
 */
public final class LogCause {

    private static final int MAX_DEPTH = 4;

    private LogCause() {
    }

    /** 예: {@code TossLoginException<-HttpClientErrorException$BadRequest http=400}. null이면 빈 문자열. */
    public static String of(Throwable t) {
        StringBuilder chain = new StringBuilder();
        Integer http = null;
        Throwable cur = t;
        for (int depth = 0; cur != null && depth < MAX_DEPTH; depth++, cur = cur.getCause()) {
            if (depth > 0) chain.append("<-");
            String name = cur.getClass().getName();
            chain.append(name, name.lastIndexOf('.') + 1, name.length());
            if (http == null && cur instanceof RestClientResponseException r) http = r.getStatusCode().value();
        }
        if (cur != null) chain.append("<-..."); // 4단을 넘었다(순환 사슬도 여기서 멈춘다)
        return http == null ? chain.toString() : chain + " http=" + http;
    }
}
