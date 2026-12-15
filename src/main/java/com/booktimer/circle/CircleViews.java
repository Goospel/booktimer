package com.booktimer.circle;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** 모임 API 응답(설계 2026-12-15-in-app-moim §7.3) — 평탄 record · 필드 이름이 앱 {@code types.ts}의 단일 출처. */
public final class CircleViews {

    private CircleViews() {
    }

    /**
     * @param endsOn    마지막 날 · null = 주간 알림 없음
     * @param joinUntil 모집 마지막 날(KST · 그날 포함)
     * @param seatsLeft 유료 모임만 · 실회원(샌드박스 아님 · 진행자 아님) 기준 · 0 미만은 0
     * @param productId 유료 모임만
     */
    public record CircleCard(long id, String name, String intro, LocalDate startsOn, LocalDate endsOn, LocalDate joinUntil,
                             Integer seatsLeft, String productId, boolean member, boolean host) {
    }

    /** @param open 모집 중이고 내가 회원이 아닌 모임 · @param mine 내가 회원인 모임(진행자 포함) */
    public record Cards(List<CircleCard> open, List<CircleCard> mine) {
    }

    /** @param newComments 내 글만 — 확인한 뒤 보이는 사람이 단 댓글 수(남의 글은 0) */
    public record CirclePostRow(long id, String title, String authorName, Instant publishedAt, boolean mine, boolean host,
                                int newComments) {
    }

    public record CircleDraftRow(long id, String draftTitle, Instant updatedAt) {
    }

    public record Room(CircleCard circle, List<CirclePostRow> posts, List<CircleDraftRow> drafts) {
    }
}
