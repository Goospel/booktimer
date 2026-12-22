package com.booktimer.auth;

import java.util.regex.Pattern;

/**
 * 토스 로그인 신원 확인 실패 — 만료·위조 인가코드, 토스 API 오류, mTLS 미설정 등.
 *
 * <p>컨트롤러는 이걸 <b>401</b>로 매핑한다. 원인을 응답으로 구분해 주지 않는 이유는, 인가코드가 틀렸는지
 * 우리 인증서가 문제인지를 클라이언트가 알아봐야 할 이유가 없고 열거 단서만 되기 때문이다(원인은 로그로 남긴다).
 */
public class TossLoginException extends RuntimeException {

    /** 실패 자리(REQ-628) — 로그는 메시지 대신 이것만 싣는다(REQ-606). 값을 늘리면 TossLoginClient의 던지는 자리와 짝을 맞춘다. */
    public enum Kind { NO_ACCESS_TOKEN, NO_USER_KEY, EMPTY_BODY, TOKEN_CALL_FAILED, ME_CALL_FAILED, TLS_BUNDLE }

    private static final Pattern SAFE_CODE = Pattern.compile("[A-Za-z0-9_.-]{1,40}");

    private final Kind kind;
    private final String failCode; // 토스가 2xx 실패로 준 errorCode(안전 문자만, 밖이면 "?") — 없으면 null

    public TossLoginException(Kind kind, String message) {
        this(kind, message, null, null);
    }

    public TossLoginException(Kind kind, String message, Throwable cause) {
        this(kind, message, cause, null);
    }

    /** failCode = 응답의 errorCode 원문 — 여기서 안전 문자만 남긴다(로그에 실린다). */
    public TossLoginException(Kind kind, String message, Throwable cause, String failCode) {
        super(message, cause);
        this.kind = kind;
        this.failCode = failCode == null ? null : SAFE_CODE.matcher(failCode).matches() ? failCode : "?";
    }

    public Kind kind() {
        return kind;
    }

    public String failCode() {
        return failCode;
    }
}
