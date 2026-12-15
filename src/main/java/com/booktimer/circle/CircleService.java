package com.booktimer.circle;

import com.booktimer.blog.BlogCommentRepository;
import com.booktimer.blog.BlogPostRepository;
import com.booktimer.blog.BlogPostService;
import com.booktimer.circle.CircleAccess.Scope;
import com.booktimer.circle.CircleViews.Cards;
import com.booktimer.circle.CircleViews.CircleCard;
import com.booktimer.circle.CircleViews.CircleDraftRow;
import com.booktimer.circle.CircleViews.CirclePostRow;
import com.booktimer.circle.CircleViews.Room;
import com.booktimer.user.User;
import com.booktimer.user.UserRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 모임 목록 · 방 · 관리자 만들기 · 넣기 · 빼기(설계 2026-12-15-in-app-moim §7.3 · §7.5). 사람은 사용자 번호(id)로 가리킨다 — 앱 OAuth
 * 가입은 {@code login_id}가 비어 있다. 참가권(IAP · S2) · 초대 코드(S3)는 아직 없다 — 지금 회원 줄은 관리자 넣기(GRANT)뿐이다.
 */
@Service
@Transactional
public class CircleService {

    static final ZoneId KST = ZoneId.of("Asia/Seoul");
    /** 방 목록 상한 — 4주 × 10명 × 2편 ≈ 80편. shortcut: 넘으면 오래된 글이 안 보인다 — 넘는 날 커서를 붙인다. */
    static final int ROOM_MAX = 200;

    private final CircleRepository circleRepository;
    private final CircleMemberRepository memberRepository;
    private final CircleAccess access;
    private final BlogPostRepository postRepository;
    private final BlogCommentRepository commentRepository;
    private final UserRepository userRepository;
    private final Clock clock;

    public CircleService(CircleRepository circleRepository, CircleMemberRepository memberRepository, CircleAccess access,
                         BlogPostRepository postRepository, BlogCommentRepository commentRepository,
                         UserRepository userRepository, Clock clock) {
        this.circleRepository = circleRepository;
        this.memberRepository = memberRepository;
        this.access = access;
        this.postRepository = postRepository;
        this.commentRepository = commentRepository;
        this.userRepository = userRepository;
        this.clock = clock;
    }

    /** 관리자 만들기 입력 — 진행자 번호는 필수(없는 번호면 400). 상품 id가 비면 무료 모임. */
    public record NewCircle(String name, String intro, LocalDate startsOn, LocalDate endsOn, LocalDate joinUntil, Integer seats,
                            String productId, Long hostUserId) {
    }

    // ── 앱 ──────────────────────────────────────────────────────────────────

    /** {@code open} = 오늘(KST) ≤ 모집 기한 ∧ 상품이 있음 ∧ 내가 회원 아님 · {@code mine} = 내가 회원인 모임(진행자 포함). */
    @Transactional(readOnly = true)
    public Cards cards(User viewer) {
        LocalDate today = LocalDate.ofInstant(clock.instant(), KST);
        Set<Long> mine = memberRepository.findByUserId(viewer.getId()).stream().map(CircleMember::getCircleId)
                .collect(Collectors.toSet());
        List<Circle> all = circleRepository.findAllByOrderByIdDesc();
        List<CircleCard> open = all.stream()
                .filter(c -> !mine.contains(c.getId()) && c.getProductId() != null && c.getJoinUntil() != null
                        && !today.isAfter(c.getJoinUntil()))
                .map(c -> card(c, viewer, false)).toList();
        return new Cards(open, all.stream().filter(c -> mine.contains(c.getId())).map(c -> card(c, viewer, true)).toList());
    }

    /** 방 — 회원만(진행자도 회원 줄이 있다) · 아니면 없는 모임과 같은 404. 글은 {@link Scope} 판정 그대로(REQ-07 · 08). */
    @Transactional(readOnly = true)
    public Room room(User viewer, long circleId) {
        Circle circle = circleRepository.findById(circleId).filter(c -> access.isMember(viewer, c.getId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, BlogPostService.CIRCLE_NOT_FOUND));
        Scope scope = access.scope(viewer, circleId);
        Map<Long, Integer> fresh = new HashMap<>();
        for (Object[] r : commentRepository.newCountsInCircle(viewer, circleId, scope.all(), scope.authors())) {
            fresh.put((Long) r[0], ((Number) r[1]).intValue());
        }
        List<CirclePostRow> posts = postRepository.findRoom(circleId, scope.all(), scope.authors(), viewer.getId(), scope.hostId(),
                PageRequest.of(0, ROOM_MAX)).stream().map(p -> {
                    boolean mine = Objects.equals(p.getUser().getId(), viewer.getId());
                    return new CirclePostRow(p.getId(), p.getTitle(), p.getUser().getNickname(), p.getPublishedAt(), mine,
                            scope.hostId() != 0 && p.getUser().getId() == scope.hostId(), mine ? fresh.getOrDefault(p.getId(), 0) : 0);
                }).toList();
        List<CircleDraftRow> drafts = postRepository.findByUserAndCircleIdAndPublishedAtIsNullOrderByUpdatedAtDesc(viewer, circleId)
                .stream().map(p -> new CircleDraftRow(p.getId(), p.getDraftTitle(), p.getUpdatedAt())).toList();
        return new Room(card(circle, viewer, true), posts, drafts);
    }

    private CircleCard card(Circle c, User viewer, boolean member) {
        Integer seatsLeft = null;
        if (c.getProductId() != null && c.getSeats() != null) {
            long real = memberRepository.realMemberIds(c.getId()).stream().filter(id -> !id.equals(c.getHostId())).count();
            seatsLeft = (int) Math.max(0, c.getSeats() - real);
        }
        return new CircleCard(c.getId(), c.getName(), c.getIntro(), c.getStartsOn(), c.getEndsOn(), c.getJoinUntil(), seatsLeft,
                c.getProductId(), member, Objects.equals(c.getHostId(), viewer.getId()));
    }

    // ── 관리자 ──────────────────────────────────────────────────────────────

    /** 진행자도 회원 줄(GRANT)을 받는다. @throws IllegalArgumentException 없는 진행자 번호 · 빈 이름 · 소개 · 시작일 */
    public Circle create(NewCircle req) {
        User host = person(req.hostUserId());
        Instant now = now();
        Circle c = circleRepository.save(Circle.of(req.name(), req.intro(), req.startsOn(), req.endsOn(), req.joinUntil(), req.seats(),
                req.productId(), host, now));
        memberRepository.save(CircleMember.of(c.getId(), host, CircleMember.Source.GRANT, false, now));
        return c;
    }

    /** 관리자 넣기(GRANT) — 이미 회원이면 그대로(멱등). @throws IllegalArgumentException 없는 모임 · 사용자 번호 */
    public void addMember(long circleId, long userId, boolean sandbox) {
        circle(circleId);
        User u = person(userId);
        if (memberRepository.findByCircleIdAndUserId(circleId, userId).isEmpty()) {
            memberRepository.save(CircleMember.of(circleId, u, CircleMember.Source.GRANT, sandbox, now()));
        }
    }

    /** 관리자 빼기 — 줄을 지운다(글 · 댓글은 남고 남에게 안 보인다). @throws IllegalArgumentException 없는 모임 · 진행자 */
    public void removeMember(long circleId, long userId) {
        if (Objects.equals(circle(circleId).getHostId(), userId)) {
            throw new IllegalArgumentException("진행자는 뺄 수 없어요");
        }
        memberRepository.findByCircleIdAndUserId(circleId, userId).ifPresent(memberRepository::delete);
    }

    /** 관리자 목록 한 줄 — 경로별 실회원 수 · 샌드박스 수 · 회원 줄. */
    public record AdminRow(Circle circle, long iap, long code, long grant, long sandbox, List<AdminMember> members) {
    }

    /** @param blogName 블로그 첫 설정을 했으면 그 이름 · 아니면 null(화면이 「—」) */
    public record AdminMember(long userId, String blogName, String source, boolean sandbox, Instant joinedAt) {
    }

    @Transactional(readOnly = true)
    public List<AdminRow> adminRows() {
        return circleRepository.findAllByOrderByIdDesc().stream().map(c -> {
            List<CircleMember> rows = memberRepository.findWithUser(c.getId());
            List<AdminMember> members = rows.stream().map(m -> new AdminMember(m.getUser().getId(),
                    m.getUser().getBlogNameConfirmedAt() == null ? null : m.getUser().getNickname(), m.getSource().name(),
                    m.isSandbox(), m.getJoinedAt())).toList();
            return new AdminRow(c, real(rows, CircleMember.Source.IAP), real(rows, CircleMember.Source.CODE),
                    real(rows, CircleMember.Source.GRANT), rows.stream().filter(CircleMember::isSandbox).count(), members);
        }).toList();
    }

    private static long real(List<CircleMember> rows, CircleMember.Source source) {
        return rows.stream().filter(m -> !m.isSandbox() && m.getSource() == source).count();
    }

    private Circle circle(long id) {
        return circleRepository.findById(id).orElseThrow(() -> new IllegalArgumentException("없는 모임이에요: " + id));
    }

    private User person(Long id) {
        if (id == null) {
            throw new IllegalArgumentException("사용자 번호를 적어 주세요");
        }
        return userRepository.findById(id).orElseThrow(() -> new IllegalArgumentException("없는 사용자 번호예요: #" + id));
    }

    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
