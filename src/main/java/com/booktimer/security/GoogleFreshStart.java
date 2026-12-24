package com.booktimer.security;

import jakarta.servlet.http.HttpSession;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.Clock;
import java.time.Duration;
import java.util.Optional;

/**
 * 웹 구글 로그인이 미인증 이메일 가입 계정 앞에서 멈춘 사실과, 화면에서 받은 「새로 시작」 확인을 세션에 둔다.
 *
 * <p>확인은 <b>멈춘 그 구글 계정(sub)</b>에, {@link #TTL} 안에, 한 번만 통한다 — 구글이 다시 오면
 * {@link #consumeConfirmed}가 멈춤과 확인을 함께 지운다. 중간 화면이 아닌 데서 구글로 나가면 확인을 거둔다({@link #leavingToGoogle}).
 * 세션은 DB에 직렬화되므로 속성은 문자열 · {@code Long}만 쓴다. 요청 스레드 밖에서는 아무것도 적지 않고 늘 「없음」이다.
 */
@Component
public class GoogleFreshStart {

    static final Duration TTL = Duration.ofMinutes(10);

    private static final String SUB = "googleFreshStart.sub";
    private static final String LOGIN_ID = "googleFreshStart.loginId";
    private static final String AT = "googleFreshStart.at";
    private static final String CONFIRMED = "googleFreshStart.confirmed";

    private final Clock clock;

    public GoogleFreshStart(Clock clock) {
        this.clock = clock;
    }

    /** 멈춘 계정 — 화면이 보일 아이디(없는 계정이면 null). */
    public record Held(String loginId) {
    }

    /** 멈췄다고 적는다 — 앞선 멈춤과 확인은 사라진다. */
    public void hold(String sub, String loginId) {
        HttpSession session = session(true);
        if (session == null) {
            return;
        }
        clear(session);
        session.setAttribute(SUB, sub);
        session.setAttribute(LOGIN_ID, loginId);
        session.setAttribute(AT, clock.millis());
    }

    /** 아직 유효한 멈춤. */
    public Optional<Held> pending() {
        HttpSession session = session(false);
        return isFresh(session) ? Optional.of(new Held((String) session.getAttribute(LOGIN_ID))) : Optional.empty();
    }

    /** 화면의 단추가 부른다 — 유효한 멈춤이 있으면 확인을 적고 참. 확인의 유효 시간은 누른 때부터 잰다. */
    public boolean confirm() {
        HttpSession session = session(false);
        if (!isFresh(session)) {
            return false;
        }
        session.setAttribute(AT, clock.millis());
        // 참이 아니라 sub를 적는다 — 세션은 속성별로 저장돼, 겹친 요청이 SUB만 다른 계정으로 바꿀 수 있다
        session.setAttribute(CONFIRMED, session.getAttribute(SUB));
        return true;
    }

    /**
     * 구글로 나갈 때마다 부른다 — 「새로 시작」의 중간 화면({@code ?fresh})이 아니라 보통 구글 단추에서 나가면 확인을 거둔다.
     * 화면이 열릴 때가 아니라 여기서 거두는 이유: 브라우저는 뒤로 온 화면을 서버에 묻지 않고 저장해 둔 것으로 보인다.
     */
    public void leavingToGoogle() {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs
                && attrs.getRequest().getParameter("fresh") == null) {
            HttpSession session = attrs.getRequest().getSession(false);
            if (session != null) {
                session.removeAttribute(CONFIRMED);
            }
        }
    }

    /** 이 구글 계정에 대한 유효한 확인이 있었는가 — 읽으면 멈춤과 확인이 모두 지워진다. */
    public boolean consumeConfirmed(String sub) {
        HttpSession session = session(false);
        if (session == null) {
            return false;
        }
        boolean confirmed = isFresh(session) && sub.equals(session.getAttribute(CONFIRMED));
        clear(session);
        return confirmed;
    }

    private boolean isFresh(HttpSession session) {
        return session != null && session.getAttribute(AT) instanceof Long at
                && clock.millis() - at < TTL.toMillis();
    }

    private static void clear(HttpSession session) {
        session.removeAttribute(SUB);
        session.removeAttribute(LOGIN_ID);
        session.removeAttribute(AT);
        session.removeAttribute(CONFIRMED);
    }

    private static HttpSession session(boolean create) {
        return RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs
                ? attrs.getRequest().getSession(create) : null;
    }
}
