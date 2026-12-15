package com.booktimer.circle;

import com.booktimer.blog.BlogPost;
import com.booktimer.user.User;
import org.springframework.stereotype.Component;

import java.util.HashSet;
import java.util.Optional;
import java.util.Set;

/**
 * 모임 글의 읽기 경계 한 곳(설계 2026-12-15-in-app-moim §7.2) — 글 보기 · 예전 문장 · 댓글 목록 · 댓글 쓰기 · 신고 · 차단 · 방 목록 ·
 * 댓글 수가 모두 이 판정({@link Scope})을 부른다. 존재도 숨긴다(부르는 쪽이 404 — 가린 글 안내도 보이는 사람에게만).
 *
 * <table>
 *   <tr><td>모임 글이 아님</td><td>{@link Scope#PUBLIC} — 관여하지 않는다</td></tr>
 *   <tr><td>진행자</td><td>모든 글쓴이 · 차단과 무관({@link Scope#blockExempt})</td></tr>
 *   <tr><td>실회원</td><td>지금 실회원 전원 ∪ {나, 진행자}</td></tr>
 *   <tr><td>샌드박스 회원</td><td>{나, 진행자}</td></tr>
 *   <tr><td>회원 줄 없음(비회원 · 빠진 회원)</td><td>{나}</td></tr>
 * </table>
 *
 * <p>shortcut: 글쓴이 집합을 쿼리 IN 인자로 넘긴다 — 회원이 수백이 되면 존재 하위 쿼리로 바꾼다(정원 10 + 진행자).
 */
@Component
public class CircleAccess {

    /** 보는 사람에게 이 모임 안에서 보이는 글쓴이. 모임 글이 아니면 PUBLIC(관여하지 않는다). */
    public record Scope(boolean all, Set<Long> authors, long hostId) {
        /** authors는 쿼리 IN 인자라 비우지 않는다. */
        public static final Scope PUBLIC = new Scope(true, Set.of(0L), 0L);

        public boolean allows(long authorId) {
            return all || authors.contains(authorId);
        }

        /** 모임 안에서 진행자가 볼 때만 차단을 보지 않는다(REQ-28). 회원 쪽은 진행자와의 차단도 그대로. 공개 글은 hostId=0이라 늘 false. */
        public boolean blockExempt(long viewerId) {
            return hostId != 0 && viewerId == hostId;
        }
    }

    private final CircleRepository circleRepository;
    private final CircleMemberRepository memberRepository;

    public CircleAccess(CircleRepository circleRepository, CircleMemberRepository memberRepository) {
        this.circleRepository = circleRepository;
        this.memberRepository = memberRepository;
    }

    /** 한 요청에 쿼리 1~3개(모임 · 내 회원 줄 · 실회원이면 실회원 번호). */
    public Scope scope(User viewer, Long circleId) {
        if (circleId == null) {
            return Scope.PUBLIC;
        }
        long me = viewer.getId();
        long hostId = circleRepository.findById(circleId).map(Circle::getHostId).orElse(0L);
        if (me == hostId) {
            return new Scope(true, Set.of(me), hostId);
        }
        Set<Long> authors = new HashSet<>();
        authors.add(me);
        Optional<CircleMember> row = memberRepository.findByCircleIdAndUserId(circleId, me);
        if (row.isPresent()) {
            if (hostId != 0) authors.add(hostId);
            if (!row.get().isSandbox()) authors.addAll(memberRepository.realMemberIds(circleId));
        }
        return new Scope(false, authors, hostId);
    }

    public boolean canSee(User viewer, BlogPost post) {
        return scope(viewer, post.getCircleId()).allows(post.getUser().getId());
    }

    /** 초안 · 올리기 — 진행자도 회원 줄이 있다. */
    public boolean isMember(User viewer, long circleId) {
        return memberRepository.findByCircleIdAndUserId(circleId, viewer.getId()).isPresent();
    }
}
