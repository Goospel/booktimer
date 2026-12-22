package com.booktimer.circle;

import com.booktimer.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface CircleRepository extends JpaRepository<Circle, Long> {

    List<Circle> findAllByOrderByIdDesc();

    /** 탈퇴 정리 — 진행자였던 모임은 진행자 없이 남는다(circle.host_user_id FK · REQ-11). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update Circle c set c.host = null where c.host = :user")
    void clearHost(@Param("user") User user);
}
