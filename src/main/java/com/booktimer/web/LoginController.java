package com.booktimer.web;

import com.booktimer.security.GoogleFreshStart;
import com.booktimer.user.UnverifiedLocalAccountException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.security.web.WebAttributes;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;

/**
 * 커스텀 로그인 화면.
 *
 * <p>Spring Security 기본 생성 페이지 대신 우리 템플릿({@code login.html})을 보여준다.
 * 인증 처리(POST /login)는 여전히 Security 필터가 담당하고, 이 컨트롤러는 GET 화면만 그린다.
 * 에러/로그아웃/가입완료 안내는 템플릿이 쿼리 파라미터({@code ?error/?logout/?registered})로 처리한다.
 * 구글 로그인이 미인증 이메일 가입 계정 앞에서 멈췄으면({@link GoogleFreshStart}) 두 길의 안내 판을 함께 보인다.
 */
@Controller
public class LoginController {

    private final GoogleFreshStart freshStart;

    public LoginController(GoogleFreshStart freshStart) {
        this.freshStart = freshStart;
    }

    @GetMapping("/login")
    public String loginForm(HttpServletRequest request, Model model) {
        if (takeHeldFailure(request.getSession(false))) {
            return "redirect:/login"; // 멈춤은 「아이디 · 비밀번호가 틀렸다」가 아니다 — 주소에서 error를 뺀다
        }
        // 렌더 전 CSRF 토큰 선확정 — 익명 로그인 폼은 세션이 없어, head가 커지면(#338) 폼 렌더 시 세션
        // 생성이 응답 커밋 이후로 밀려 500(IllegalStateException). 배경 T-033·T-049, N-044·N-077.
        CsrfTokenUtil.precommit(request);
        freshStart.pending().ifPresent(held -> model.addAttribute("googleHeld", held));
        return "login";
    }

    /**
     * 「그 계정을 지우고 구글로 새로 시작」 — 확인을 적고, 구글로 넘어가는 중간 화면을 <b>200으로</b> 돌려준다.
     * 여기서 리다이렉트하면 CSP {@code form-action 'self'}가 폼 제출에 이어지는 구글 이동을 막는다(화면이 멈춘다).
     */
    @PostMapping("/google-fresh-start")
    public String googleFreshStart() {
        return freshStart.confirm() ? "google-fresh-start" : "redirect:/login";
    }

    /** 이번 실패가 구글 멈춤이면 참 — 한 번 읽으면 지워, 그 뒤의 다른 실패(로그인 제한 등) 알림은 보이게 한다. */
    private static boolean takeHeldFailure(HttpSession session) {
        if (session == null || !(session.getAttribute(WebAttributes.AUTHENTICATION_EXCEPTION)
                instanceof UnverifiedLocalAccountException)) {
            return false;
        }
        session.removeAttribute(WebAttributes.AUTHENTICATION_EXCEPTION);
        return true;
    }
}
