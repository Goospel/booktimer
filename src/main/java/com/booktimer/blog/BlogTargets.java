package com.booktimer.blog;

import com.booktimer.circle.CircleAccess;
import com.booktimer.user.User;
import org.springframework.stereotype.Component;

import java.util.Optional;

/**
 * 신고 · 차단의 대상 판정 한 곳(B2b · 계획 §4.4 · §4.7) — <b>공개 대상</b>이면 그 글쓴이: 글 = 올림 ∧ 가리지 않음 / 댓글 = 가리지 않음 ∧
 * 그 글이 올림 ∧ 가리지 않음. 아니면(초안 · 가린 것 · 없는 id) 빈 값 — 부르는 쪽이 같은 404로 답한다(존재 · 이름 비노출).
 *
 * <p><b>보는 사람 쪽 술어(차단 관계 · 내 신고)는 일부러 넣지 않는다</b>: 차단이 피해자의 신고 길을 막지 않게 · 신고 뒤 차단과 두 번
 * 누른 차단이 404가 되지 않게. 공개 대상의 글쓴이 이름은 로그인하지 않은 웹에서도 누구나 본다(약관 ⑤ · D14) — 숨길 것이 없다.
 */
@Component
class BlogTargets {

    private final BlogPostRepository postRepository;
    private final BlogCommentRepository commentRepository;
    private final CircleAccess circleAccess;

    BlogTargets(BlogPostRepository postRepository, BlogCommentRepository commentRepository, CircleAccess circleAccess) {
        this.postRepository = postRepository;
        this.commentRepository = commentRepository;
        this.circleAccess = circleAccess;
    }

    /**
     * 모임 글 · 그 글의 댓글은 보는 사람에게 보일 때만 대상이다(모임 설계 REQ-05 · 08 — 댓글이면 글쓴이와 댓글 글쓴이가 모두 보여야).
     * 공개 글은 {@link CircleAccess.Scope#PUBLIC}이라 지금과 같다.
     */
    Optional<User> publicAuthor(User viewer, BlogReport.Target type, long id) {
        return switch (type) {
            case POST -> postRepository.findById(id).filter(BlogPost::live)
                    .filter(p -> circleAccess.canSee(viewer, p)).map(BlogPost::getUser);
            case COMMENT -> commentRepository.findById(id).filter(c -> !c.hidden() && c.getPost().live())
                    .filter(c -> {
                        CircleAccess.Scope scope = circleAccess.scope(viewer, c.getPost().getCircleId());
                        return scope.allows(c.getPost().getUser().getId()) && scope.allows(c.getUser().getId());
                    }).map(BlogComment::getUser);
        };
    }
}
