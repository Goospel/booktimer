package com.booktimer.circle;

import com.booktimer.user.User;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.time.Instant;

/**
 * 모임 회원 줄(V112) — 한 모임에 한 사람 한 줄. {@code sandbox}면 진행자와 자기 것만 본다(심사 · TestFlight 격리 — §6 결정 7).
 * 빼면 줄을 지운다(다시 넣으면 다시 보인다).
 */
@Entity
@Table(name = "circle_member", uniqueConstraints = @UniqueConstraint(name = "uq_circle_member", columnNames = {"circle_id", "user_id"}))
public class CircleMember {

    /** 들어온 길 — 진행자는 GRANT. IAP(S2) · CODE(S3)는 아직 만드는 곳이 없다. */
    public enum Source { IAP, CODE, GRANT }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "circle_id", nullable = false)
    private Long circleId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id")
    private User user;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Source source;

    @Column(nullable = false)
    private boolean sandbox;

    @Column(name = "joined_at", nullable = false)
    private Instant joinedAt;

    protected CircleMember() {
    }

    public static CircleMember of(long circleId, User user, Source source, boolean sandbox, Instant now) {
        CircleMember m = new CircleMember();
        m.circleId = circleId;
        m.user = user;
        m.source = source;
        m.sandbox = sandbox;
        m.joinedAt = now;
        return m;
    }

    public Long getId() {
        return id;
    }

    public Long getCircleId() {
        return circleId;
    }

    public User getUser() {
        return user;
    }

    public Source getSource() {
        return source;
    }

    public boolean isSandbox() {
        return sandbox;
    }

    public Instant getJoinedAt() {
        return joinedAt;
    }
}
