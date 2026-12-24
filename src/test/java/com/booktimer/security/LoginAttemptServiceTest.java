package com.booktimer.security;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * LoginAttemptService 단위 테스트 — 무차별 대입(brute-force) 방어 코어.
 *
 * <p>핵심 규칙: 같은 키(클라이언트 IP)로 인증이 {@link LoginAttemptService#MAX_ATTEMPTS}회
 * 연속 실패하면 {@link LoginAttemptService#LOCKOUT} 동안 잠긴다. 성공하면 그 계정의 실패가 지워지고,
 * 잠금 시간이 지나면 자동으로 풀린다. 시간 의존을 결정적으로 만들기 위해 가변 {@link Clock}을 주입한다.
 */
class LoginAttemptServiceTest {

    private static final String KEY = "1.2.3.4";
    private static final String ACCOUNT = "reader1";
    private static final Instant START = Instant.parse("2026-06-02T00:00:00Z");

    private MutableClock clock;
    private LoginAttemptService service;

    @BeforeEach
    void setUp() {
        clock = new MutableClock(START);
        service = new LoginAttemptService(clock);
    }

    private void failTimes(int n) {
        for (int i = 0; i < n; i++) {
            service.recordFailure(KEY, ACCOUNT);
        }
    }

    @Test
    @DisplayName("임계치 미만(MAX-1회) 실패면 잠기지 않는다")
    void belowThreshold_notBlocked() {
        failTimes(LoginAttemptService.MAX_ATTEMPTS - 1);

        assertThat(service.isBlocked(KEY)).isFalse();
    }

    @Test
    @DisplayName("임계치(MAX회) 실패면 잠긴다")
    void atThreshold_blocked() {
        failTimes(LoginAttemptService.MAX_ATTEMPTS);

        assertThat(service.isBlocked(KEY)).isTrue();
    }

    @Test
    @DisplayName("성공하면 실패 카운터가 초기화되어 잠기지 않는다")
    void success_resetsCounter() {
        failTimes(LoginAttemptService.MAX_ATTEMPTS - 1);
        service.recordSuccess(KEY, ACCOUNT);
        service.recordFailure(KEY, ACCOUNT);

        assertThat(service.isBlocked(KEY)).isFalse();
    }

    @Test
    @DisplayName("아주 긴 이름의 성공은 다른 기록을 건드리지 않는다")
    void overlongAccountSuccess_leavesOtherRecords() {
        for (int i = 0; i < LoginAttemptService.MAX_ATTEMPTS - 1; i++) {
            service.recordFailure(KEY, "x".repeat(60));
        }
        service.recordSuccess(KEY, "y".repeat(60));
        service.recordFailure(KEY, ACCOUNT);

        assertThat(service.isBlocked(KEY)).isTrue();
    }

    @Test
    @DisplayName("여러 계정이 섞여도 시도 제한 합계가 맞다")
    void mixedAccounts_countTogether() {
        failTimes(LoginAttemptService.MAX_ATTEMPTS - 1);
        service.recordSuccess(KEY, "someone_else");
        service.recordFailure(KEY, "someone_else");

        assertThat(service.isBlocked(KEY)).isTrue();
    }

    @Test
    @DisplayName("대문자로 잘못 적어 실패한 기록도 그 계정이 성공하면 지워진다")
    void success_clearsFailuresIgnoringCase() {
        for (int i = 0; i < LoginAttemptService.MAX_ATTEMPTS - 1; i++) {
            service.recordFailure(KEY, "Reader1");
        }
        service.recordSuccess(KEY, ACCOUNT);
        service.recordFailure(KEY, ACCOUNT);

        assertThat(service.isBlocked(KEY)).isFalse();
    }

    @Test
    @DisplayName("계정 길이를 넘는 입력도 실패로 센다")
    void overlongAccount_isCounted() {
        for (int i = 0; i < LoginAttemptService.MAX_ATTEMPTS; i++) {
            service.recordFailure(KEY, i + "x".repeat(60));
        }

        assertThat(service.isBlocked(KEY)).isTrue();
    }

    @Test
    @DisplayName("잠금 시간이 지나면 자동으로 풀린다")
    void lockoutExpires() {
        failTimes(LoginAttemptService.MAX_ATTEMPTS);
        assertThat(service.isBlocked(KEY)).isTrue();

        clock.advance(LoginAttemptService.LOCKOUT.plusSeconds(1));

        assertThat(service.isBlocked(KEY)).isFalse();
    }

    @Test
    @DisplayName("키(IP)가 다르면 서로 영향을 주지 않는다")
    void differentKeys_independent() {
        failTimes(LoginAttemptService.MAX_ATTEMPTS);

        assertThat(service.isBlocked(KEY)).isTrue();
        assertThat(service.isBlocked("9.9.9.9")).isFalse();
    }

    @Test
    @DisplayName("아무 실패도 없는 키는 잠기지 않는다")
    void unknownKey_notBlocked() {
        assertThat(service.isBlocked("never@seen")).isFalse();
    }

    @Test
    @DisplayName("맵 무제한 성장 방어: 서로 다른 IP 키가 임계(SWEEP_THRESHOLD)를 넘은 뒤 잠금 시간이 지나면, 다음 실패 기록에서 만료 키가 한 번에 쓸려 맵이 임계 아래로 준다 — 분산 출처는 삭제 없이 키를 무한히 늘린다")
    void sweepsExpiredKeys_whenOverThreshold() {
        for (int i = 0; i <= LoginAttemptService.SWEEP_THRESHOLD; i++) {
            service.recordFailure("ip-" + i, ACCOUNT);
        }
        assertThat(service.sizeForTest()).isGreaterThan(LoginAttemptService.SWEEP_THRESHOLD);

        clock.advance(LoginAttemptService.LOCKOUT.plusSeconds(1)); // 전부 만료시킨다
        service.recordFailure("trigger", ACCOUNT);

        assertThat(service.sizeForTest()).isLessThanOrEqualTo(1); // 만료분 전부 삭제 + trigger 1건
    }

    @Test
    @DisplayName("양성 대조군: 시계를 안 돌리면(아직 잠금 유효) 임계를 넘어도 아무것도 지워지지 않는다 — sweep이 '만료'만 지운다는 판별력")
    void sweep_doesNotDropLiveKeys() {
        for (int i = 0; i <= LoginAttemptService.SWEEP_THRESHOLD; i++) {
            service.recordFailure("ip-" + i, ACCOUNT);
        }
        int before = service.sizeForTest();
        // 트리거 '전에' 임계를 넘었는지 먼저 못 박는다 — 이게 없으면 sweep이 만료 여부를 무시하고
        // 전부 지우는 구현(removeIf(e -> true))에서도 before가 이미 작아진 뒤라 before+1이 성립해 초록이다.
        assertThat(before).isGreaterThan(LoginAttemptService.SWEEP_THRESHOLD);

        service.recordFailure("trigger", ACCOUNT); // 시계 그대로 — 만료 0건

        assertThat(service.sizeForTest()).isEqualTo(before + 1);
    }

    /** 테스트용 가변 시계 — {@link #advance(Duration)}로 "지금"을 앞당긴다. */
    private static final class MutableClock extends Clock {
        private Instant now;

        MutableClock(Instant start) {
            this.now = start;
        }

        void advance(Duration d) {
            now = now.plus(d);
        }

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }
    }
}
