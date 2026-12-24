package com.booktimer.security;

/**
 * 세션이 로그인할 때의 계정과 지금 해석된 계정이 다르다(또는 그 계정이 없다) — 세션은 이미 끊겼고, 전역 처리기가
 * 로그인 화면({@code /api/**}는 401)으로 보낸다. 서버 결함이 아니라 {@link AuthenticatedUserNotFoundException}과 가른다.
 */
public class SessionAccountMismatchException extends RuntimeException {

    public SessionAccountMismatchException() {
        super("session belongs to another account");
    }
}
