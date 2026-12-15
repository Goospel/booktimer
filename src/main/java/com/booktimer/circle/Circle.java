package com.booktimer.circle;

import com.booktimer.user.User;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

import java.time.Instant;
import java.time.LocalDate;

/**
 * 모임(설계 2026-12-15-in-app-moim §7.1 · V112) — 관리자만 만든다. 진행자는 {@code host_user_id} 하나가 정본이다(진행자도 회원 줄을
 * 받는다). 모임 글은 {@code blog_post.circle_id}로 이 행을 가리킨다. {@code join_code_hash}(S3 조건부)는 아직 매핑하지 않는다.
 */
@Entity
@Table(name = "circle")
public class Circle {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 40)
    private String name;

    @Column(nullable = false, length = 1000)
    private String intro;

    @Column(name = "starts_on", nullable = false)
    private LocalDate startsOn;

    @Column(name = "ends_on")
    private LocalDate endsOn;

    /** 모집 마지막 날(KST · 그날 포함) — null이면 모집하지 않는다. */
    @Column(name = "join_until")
    private LocalDate joinUntil;

    @Column
    private Integer seats;

    @Column(name = "product_id", length = 100, unique = true)
    private String productId;

    /** 탈퇴하면 null(AccountService.purge) — 모임은 남는다. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "host_user_id")
    private User host;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected Circle() {
    }

    /** @throws IllegalArgumentException 이름 · 소개 · 시작일 빔 · 길이 */
    public static Circle of(String name, String intro, LocalDate startsOn, LocalDate endsOn, LocalDate joinUntil, Integer seats,
                            String productId, User host, Instant now) {
        if (name == null || name.isBlank() || name.strip().length() > 40) {
            throw new IllegalArgumentException("이름은 1~40자로 적어 주세요");
        }
        if (intro == null || intro.isBlank() || intro.strip().length() > 1000) {
            throw new IllegalArgumentException("소개는 1~1,000자로 적어 주세요");
        }
        if (startsOn == null) {
            throw new IllegalArgumentException("시작일을 적어 주세요");
        }
        Circle c = new Circle();
        c.name = name.strip();
        c.intro = intro.strip();
        c.startsOn = startsOn;
        c.endsOn = endsOn;
        c.joinUntil = joinUntil;
        c.seats = seats;
        c.productId = productId == null || productId.isBlank() ? null : productId.strip();
        c.host = host;
        c.createdAt = now;
        return c;
    }

    public Long getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public String getIntro() {
        return intro;
    }

    public LocalDate getStartsOn() {
        return startsOn;
    }

    public LocalDate getEndsOn() {
        return endsOn;
    }

    public LocalDate getJoinUntil() {
        return joinUntil;
    }

    public Integer getSeats() {
        return seats;
    }

    public String getProductId() {
        return productId;
    }

    /** 진행자 번호 — 없으면(탈퇴) null. 지연 프록시의 id라 사용자 행을 읽지 않는다. */
    public Long getHostId() {
        return host == null ? null : host.getId();
    }
}
