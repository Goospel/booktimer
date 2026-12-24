package com.booktimer.user;

import org.springframework.security.oauth2.core.OAuth2AuthenticationException;

/**
 * 웹 구글 로그인이 같은 이메일의 미인증 이메일 가입 계정을 만났고 「새로 시작」 확인이 없어 멈췄다 — 계정은 그대로다.
 *
 * <p>인증 실패 처리기가 이 예외를 세션(DB 직렬화)에 담으므로 칸은 문자열만 둔다.
 */
public class UnverifiedLocalAccountException extends OAuth2AuthenticationException {

    private static final long serialVersionUID = 1L;

    private final String loginId;

    /** @param loginId 멈춘 계정의 아이디(없으면 null) */
    public UnverifiedLocalAccountException(String loginId) {
        super("unverified_local_account");
        this.loginId = loginId;
    }

    public String getLoginId() {
        return loginId;
    }
}
