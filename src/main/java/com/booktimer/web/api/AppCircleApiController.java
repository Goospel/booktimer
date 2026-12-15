package com.booktimer.web.api;

import com.booktimer.circle.CircleService;
import com.booktimer.circle.CircleViews.Cards;
import com.booktimer.circle.CircleViews.Room;
import com.booktimer.security.CurrentUserService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;

/**
 * 앱 안 모임 API(설계 2026-12-15-in-app-moim §7.3 · S1) — {@code /api/app/**} Bearer 체인. 글 쓰기 · 읽기 · 댓글 · 신고 · 차단은 기존
 * 블로그 API를 그대로 쓴다(초안 만들기에 {@code circleId}). 참가(S2)는 아직 없다. 경로에 {@code /share} · {@code /visibility}를 두지 않는다.
 */
@RestController
public class AppCircleApiController {

    private final CurrentUserService currentUserService;
    private final CircleService circleService;

    public AppCircleApiController(CurrentUserService currentUserService, CircleService circleService) {
        this.currentUserService = currentUserService;
        this.circleService = circleService;
    }

    @GetMapping("/api/app/circles")
    public Cards circles(Principal principal) {
        return circleService.cards(currentUserService.resolve(principal));
    }

    /** @return 200 / 404 회원 아님 · 없는 모임 */
    @GetMapping("/api/app/circles/{id}/posts")
    public Room room(@PathVariable long id, Principal principal) {
        return circleService.room(currentUserService.resolve(principal), id);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<String> plainText(ResponseStatusException e) {
        return AppAuthApiController.plainTextError(e);
    }
}
