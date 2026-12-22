package com.booktimer.circle;

import com.booktimer.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface CircleMemberRepository extends JpaRepository<CircleMember, Long> {

    Optional<CircleMember> findByCircleIdAndUserId(Long circleId, Long userId);

    /** 실회원(샌드박스 아님)의 사용자 번호 — 실회원이 보는 글쓴이 집합의 몸통(§7.2). */
    @Query("select m.user.id from CircleMember m where m.circleId = :circleId and m.sandbox = false")
    List<Long> realMemberIds(@Param("circleId") Long circleId);

    /** 관리자 · 남은 자리 — 사람 이름까지(fetch join). */
    @Query("select m from CircleMember m join fetch m.user where m.circleId = :circleId order by m.joinedAt, m.id")
    List<CircleMember> findWithUser(@Param("circleId") Long circleId);

    List<CircleMember> findByUserId(Long userId);

    /** 탈퇴 정리 — circle_member.user_id FK(REQ-11). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from CircleMember m where m.user = :user")
    void deleteByUser(@Param("user") User user);
}
