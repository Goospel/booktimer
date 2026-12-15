package com.booktimer.web;

import com.booktimer.circle.CircleService;
import com.booktimer.circle.CircleService.NewCircle;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.time.LocalDate;

/**
 * 관리자 모임 화면(설계 2026-12-15-in-app-moim §7.5) — 만들기 · 회원 넣기 · 빼기. 사람은 <b>사용자 번호(id)</b>로 가리킨다(앱 OAuth 가입은
 * login_id가 없다 — 번호는 앱 「문의하기」 메일 본문 · 로그의 {@code user=}). 접근은 {@code SecurityConfig}의
 * {@code /admin/** → ADMIN}이 한 번에 막는다 · POST는 CSRF. 입력 오류는 경고 문구로 돌려보낸다(관리자 화면 관례).
 */
@Controller
public class AdminCircleController {

    private static final String BACK = "redirect:/admin/circles";

    private final CircleService circleService;

    public AdminCircleController(CircleService circleService) {
        this.circleService = circleService;
    }

    @GetMapping("/admin/circles")
    public String list(HttpServletRequest request, Model model) {
        CsrfTokenUtil.precommit(request); // 폼 렌더 전 세션 선확정 — commit-후-500 방어(T-049)
        model.addAttribute("circles", circleService.adminRows());
        return "admin-circles";
    }

    @PostMapping("/admin/circles")
    public String create(@RequestParam String name, @RequestParam String intro,
                         @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate startsOn,
                         @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate endsOn,
                         @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate joinUntil,
                         @RequestParam(required = false) Integer seats, @RequestParam(required = false) String productId,
                         @RequestParam(required = false) Long hostUserId, RedirectAttributes flash) {
        return guard(flash, () -> circleService.create(new NewCircle(name, intro, startsOn, endsOn, joinUntil, seats, productId,
                hostUserId)));
    }

    @PostMapping("/admin/circles/{id}/members")
    public String add(@PathVariable long id, @RequestParam(required = false) Long userId,
                      @RequestParam(defaultValue = "false") boolean sandbox, RedirectAttributes flash) {
        return guard(flash, () -> circleService.addMember(id, userId == null ? 0 : userId, sandbox));
    }

    @PostMapping("/admin/circles/{id}/members/{userId}/remove")
    public String remove(@PathVariable long id, @PathVariable long userId, RedirectAttributes flash) {
        return guard(flash, () -> circleService.removeMember(id, userId));
    }

    private static String guard(RedirectAttributes flash, Runnable action) {
        try {
            action.run();
        } catch (IllegalArgumentException e) {
            flash.addFlashAttribute("error", e.getMessage());
        }
        return BACK;
    }
}
