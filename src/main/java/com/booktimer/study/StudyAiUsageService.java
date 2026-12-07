package com.booktimer.study;

import com.booktimer.study.StudyAiUsage.Kind;
import com.booktimer.user.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;

/**
 * AI 호출의 하루 상한 — 「선점 → 호출 → 실패하면 환불」의 선점·환불 쪽. Claude 호출(글쓰기 · 분석 · 사진 읽기)은
 * <b>확정 원가가 0인 실패만</b> 돌려준다 — 응답이 없었거나(시간 초과 · 연결 끊김) 청구가 없는 실패
 * ({@link #refundBothUnlessCharged} — 2026-12-07). 응답을 받아 돈이 나간 실패는 몫을 쓴 것이다. V85 · V87 주석
 * 「외부 호출이 실패하면 … 되돌린다」는 그 뒤 반만 맞다(적용된 마이그레이션이라 못 고친다).
 *
 * <p><b>날짜 키는 사용자당·전역 둘 다 UTC다</b>({@link #utcDay}) — <b>유저 타임존은 키로 쓸 수 없다</b>.
 * 그 값은 사용자가 설정에서 제한 없이 바꿀 수 있어, 자정 근처에 UTC+14 같은 「이미 내일」인 존으로 옮기면
 * 새 날짜 행이 생겨 그 날 몫이 두 배가 된다(보안 리뷰 2026-09-08 S-3, 회귀 테스트
 * {@code StudyAiUsageServiceTest#timezoneChangeDoesNotResetTheShare}). 전역 상한은 처음부터 UTC였고,
 * 사용자당 상한도 2026-09-13에 UTC로 통일했다 — 대가는 「오늘 남은 몫」이 유저 자정이 아니라 <b>UTC
 * 자정(KST 09:00)</b>에 리셋되는 것이고, 우회 가능한 상한보다 그게 낫다. 달력·일정의 경계는 여전히
 * 유저 타임존이다({@link StudyDates} — 그쪽은 사용자가 보는 날짜라 바뀌는 게 맞다).
 *
 * <p><b>트랜잭션을 클래스에 두르지 않는다.</b> 호출부(분석)는 AI 호출을 트랜잭션 밖에 두려고
 * {@code SUPPORTS}로 도는데, 여기서 트랜잭션을 열어 감싸면 그 안에서 외부 호출을 기다리는 모양이 된다.
 * 대신 리포지터리 메서드마다 자기 트랜잭션이 붙어 있어(그쪽 javadoc) 각 문장이 즉시 커밋된다 —
 * 그래야 동시 요청이 서로의 선점을 본다.
 *
 * <p>설계는 {@code REQUIRES_NEW}였다. 바꾼 이유는 <b>테스트에서만 다른 결과</b>가 나오기 때문이다:
 * {@code @Transactional} 통합 테스트는 사용자를 커밋하지 않은 채 두는데, REQUIRES_NEW로 열린 안쪽
 * 트랜잭션은 그 사용자를 못 봐 FK 위반으로 죽는다. 운영 경로는 애초에 트랜잭션이 없어 둘이 같다.
 */
@Service
public class StudyAiUsageService {

    private static final Logger log = LoggerFactory.getLogger(StudyAiUsageService.class);

    private final StudyAiUsageRepository usageRepository;
    private final StudyAiDailyTotalRepository dailyTotalRepository;

    /**
     * 서비스 전체가 하루에 부를 수 있는 AI 호출 수 — <b>차단기</b>다.
     *
     * <p>{@link StudyAiUsage.Kind}의 몫은 상수인데 이건 프로퍼티인 것이 의도다. 거기 javadoc이 「설정으로
     * 빼면 운영에서 몇으로 켜져 있나를 코드에서 못 읽는다」며 상수를 고집하는 것은 <b>제품 규칙</b>이기
     * 때문이고, 이건 규칙이 아니라 사고 대응 장치다 — 0으로 내리면 전면 차단된다. 다만 운영 {@code .env}는 이
     * env를 싣지 않아({@code render-env.sh}는 {@code SECRET_MAP}에 있는 SSM 파라미터만 쓴다) 운영 값을 바꾸려면
     * 배포가 필요하다. 당장 멈추는 길은 Console에서 키를 끄는 것이다(deploy-aws.md 12-4).
     *
     * <p>기본값 300의 근거(2026-12-07 50에서 올림 — 앱 출시 전, plan.md C14): 50이면 글쓰기 AI(사용자당 하루 20)를
     * 많이 쓰는 세 명이 그날 모두의 AI를 멈춘다. 300을 다 써도 대부분은 글쓰기(회당 최악 약 $0.004)라 하루 약 $2.5다.
     * 가장 비싼 공부 분석(회당 최악 약 $0.16)은 승인자만 하루 1회라 몇 건뿐이고, 그 이상은 월 원가 상한
     * ({@code booktimer.ai.monthly-budget-usd})이 묶는다. 2026-12-07부터는 응답을 받아 돈이 나간 실패도 몫을 써서 이 천장이 실제
     * 지출을 묶는다(응답 없이 끝난 호출은 몫을 돌려받는다 — 그 추정치는 월 원가 상한이 묶는다).
     */
    private final int dailyCap;

    public StudyAiUsageService(StudyAiUsageRepository usageRepository,
                               StudyAiDailyTotalRepository dailyTotalRepository,
                               @Value("${booktimer.study.ai.daily-cap:300}") int dailyCap) {
        this.usageRepository = usageRepository;
        this.dailyTotalRepository = dailyTotalRepository;
        this.dailyCap = dailyCap;
    }

    /**
     * <b>전역</b> 하루 몫에서 한 번을 선점한다 — 사용자당 상한 위에 얹은 차단기.
     *
     * <p>흐름은 {@link #tryConsume}과 같다(UPDATE 먼저, 없으면 INSERT 후 다시 UPDATE). 다른 것은
     * 사용자가 없다는 점뿐이다 — <b>날짜 키는 이제 양쪽 다 UTC</b>다(클래스 javadoc의 S-3).
     *
     * <p><b>호출 순서는 사용자 몫 다음이다.</b> 전역을 먼저 두면 「내 하루 4번째 요청」 같은 흔한 거절이
     * 매번 이 카운터를 올렸다 되돌린다 — 뒤에 두면 이 수가 「실제로 호출까지 갔을 요청」을 뜻하게 되고,
     * 그게 사고 분석 때 보고 싶은 값이다.
     *
     * @return 선점했으면 {@code true}, 그 날 전체 몫을 다 썼으면 {@code false}(호출부가 503)
     */
    public boolean tryConsumeGlobal(Instant now) {
        LocalDate day = utcDay(now);
        if (dailyTotalRepository.consume(day, dailyCap) == 1) {
            return true;
        }
        // 첫 0은 「행이 없었다」일 수도 있다 — tryConsume과 같은 경합 창이다(T-261).
        if (!dailyTotalRepository.existsByUsageDate(day)) {
            try {
                dailyTotalRepository.save(StudyAiDailyTotal.of(day));
            } catch (DataAccessException e) {
                log.debug("전역 상한 카운터 생성 경합 — 다시 선점 시도: {}", e.toString());
            }
        }
        return dailyTotalRepository.consume(day, dailyCap) == 1;
    }

    /**
     * 선점한 전역 몫을 되돌린다 — <b>외부 호출이 실패했을 때만</b>.
     *
     * <p>⚠️ 이 환불을 빠뜨리면 실패한 호출이 <b>서비스 전체의</b> 그 날 예산을 먹는다(사용자당 카운터의
     * 누락보다 파급이 크다). 네 호출부(일정 · 분석 · 사진 읽기 · 글쓰기) 전부에 짝이 있어야 한다 — Claude 셋은 확정
     * 원가가 0인 실패에만({@link #refundBothUnlessCharged}).
     */
    public void refundGlobal(Instant now) {
        dailyTotalRepository.refund(utcDay(now));
    }

    /** 하루 상한의 날짜 키 — 사용자당·전역 <b>둘 다 UTC</b>다(클래스 javadoc의 S-3). */
    private static LocalDate utcDay(Instant now) {
        return LocalDate.ofInstant(now, ZoneOffset.UTC);
    }

    /**
     * 두 몫을 <b>한 번에</b> 선점한다 — 호출부가 짝을 손으로 맞추지 않게 한다.
     *
     * <p>이 메서드가 있는 이유는 순전히 <b>실수 방지</b>다. 호출부는 넷(일정 · 분석 · 사진 읽기 · 글쓰기)이고
     * 각각 환불 지점이 둘씩이라, 손으로 짝을 맞추면 8곳 중 하나를 언젠가 빠뜨린다. 그리고 전역 환불 누락은
     * <b>가장 조용한 결함</b>이다 — 실패한 호출이 서비스 전체의 그 날 예산을 야금야금 먹다가, 멀쩡한
     * 사용자가 어느 오후부터 503을 받는다.
     *
     * <p>순서는 <b>사용자 몫이 먼저</b>다({@link #tryConsumeGlobal}의 javadoc 참조). 전역에서 막히면
     * 사용자 몫을 되돌린다 — 서비스 전체 사정으로 개인이 자기 몫을 잃으면 안 된다.
     *
     * <p>두 몫의 날짜 키가 <b>같은 {@link #utcDay}</b>인 것이 요점이다 — 사용자당 키만 유저 타임존이면
     * 자정 근처에 존을 바꿔 몫을 두 배로 쓸 수 있었다(클래스 javadoc의 S-3).
     */
    public Grant tryConsumeBoth(User user, Instant now, Kind kind) {
        LocalDate today = utcDay(now);
        if (!tryConsume(user, today, kind)) {
            return Grant.USER_EXHAUSTED;
        }
        if (!tryConsumeGlobal(now)) {
            refund(user, today, kind);
            log.warn("전역 AI 하루 상한 소진 — cap={} user={}", dailyCap, user.getId());
            return Grant.GLOBAL_EXHAUSTED;
        }
        return Grant.OK;
    }

    /**
     * 두 몫을 한 번에 되돌린다 — {@link #tryConsumeBoth}의 짝. 외부 호출이 실패했을 때만 부른다 — 원가를 세는 Claude 호출은
     * {@link #refundBothUnlessCharged}로 부른다.
     */
    public void refundBoth(User user, Instant now, Kind kind) {
        refund(user, utcDay(now), kind);
        refundGlobal(now);
    }

    /**
     * 실패한 Claude 호출의 하루 몫 정산 — <b>확정 원가가 0인 실패만</b> 두 몫을 돌려준다(2026-12-07 Q1 (나)).
     *
     * @param chargedMicroUsd 응답으로 확정된 원가(usage × 단가) — 0보다 크면 돈이 나갔으니 그 몫은 쓴 것이다.
     *                        응답 없이 끝난 호출의 추정치는 넣지 않는다(호출부가 0으로 접는다 — 공부 AiResult.chargedMicroUsd() ·
     *                        글쓰기 charged). 일정(Gemini)은 원가를 세지 않아 {@link #refundBoth}를 그대로 쓴다.
     */
    public void refundBothUnlessCharged(User user, Instant now, Kind kind, long chargedMicroUsd) {
        if (chargedMicroUsd <= 0) {
            refundBoth(user, now, kind);
        }
    }

    /**
     * 선점 결과 — {@code boolean}이 아닌 이유는 <b>거절의 두 갈래가 서로 다른 안내</b>이기 때문이다.
     * 내 몫 소진은 「내일 다시」(429)이고, 전역 소진은 서비스 사정이라 사용자가 고칠 것이 없다(503).
     */
    public enum Grant {
        OK,
        /** 이 사용자가 오늘 자기 몫을 다 썼다. */
        USER_EXHAUSTED,
        /** 서비스 전체가 오늘 몫을 다 썼다 — 사용자 몫은 되돌려 두었다. */
        GLOBAL_EXHAUSTED
    }

    /**
     * 오늘 몫에서 한 번을 선점한다.
     *
     * <p>흐름이 「UPDATE 먼저, 없으면 INSERT 후 다시 UPDATE」인 것이 요점이다 — 판단이 전부 DB의 WHERE
     * 안에 있어 동시 요청 열이 와도 정확히 {@code max}개만 통과한다. INSERT 경합은 UNIQUE가 심판하고,
     * 진 쪽은 예외를 삼키고 두 번째 UPDATE로 간다(그때는 행이 있으므로 정상 경쟁이 된다).
     *
     * <p><b>package-private인 것이 의도다</b> — 키 계산을 밖에서 못 하게 봉인한다. 운영 코드는
     * {@link #tryConsumeBoth}(=Instant)만 쓰고, 이 오버로드는 같은 패키지의 산술 테스트 몫이다(S-3).
     *
     * @return 선점했으면 {@code true}, 오늘 몫을 다 썼으면 {@code false}(호출부가 429)
     */
    boolean tryConsume(User user, LocalDate day, Kind kind) {
        if (usageRepository.consume(user, day, kind, kind.max()) == 1) {
            return true;
        }
        // 첫 0은 「소진」이 아니라 「그때 행이 없었다」일 수 있다 — 그 사이 남이 행을 만들었으면 여기서
        // 거절하면 몫이 남았는데 막는다(T-261). 판정은 아래 두 번째 UPDATE만 한다 — MySQL에선 그때 행이
        // 반드시 보인다(진 INSERT도 UPDATE도 이긴 쪽 커밋을 기다린다). H2는 미커밋 중복을 즉시 던져
        // 이론상 좁은 창이 남는다(테스트 DB 한정).
        if (!usageRepository.existsByUserAndUsageDateAndKind(user, day, kind)) {
            try {
                usageRepository.save(StudyAiUsage.of(user, day, kind));
            } catch (DataAccessException e) {
                log.debug("상한 카운터 생성 경합 — 다시 선점 시도: {}", e.toString());
            }
        }
        return usageRepository.consume(user, day, kind, kind.max()) == 1;
    }

    /**
     * 선점한 몫을 되돌린다 — <b>외부 호출이 실패했을 때만</b> 부른다. 장애로 오늘 몫을 잃지 않게 하는
     * 장치이지, 취소 기능이 아니다.
     *
     * <p>{@link #tryConsume}과 같은 이유로 package-private다 — 키 계산을 밖에서 못 하게(운영 코드는
     * {@link #refundBoth} · {@link #refundBothUnlessCharged}만 쓴다).
     */
    void refund(User user, LocalDate day, Kind kind) {
        usageRepository.refund(user, day, kind);
    }

    /**
     * 오늘 남은 몫 — 시각을 받는 쪽. <b>호출부는 이걸 쓴다.</b>
     *
     * <p>날짜 키를 소진·환불과 <b>같은 규칙</b>으로 고정하기 위해 있다. 아래 오버로드에 유저 타임존 날짜를
     * 넣으면 「남은 몫은 2인데 쓰면 거절」 같은 어긋남이 자정 근처에 난다 — 키 계산이 두 곳에 있으면
     * 언젠가 갈린다(S-3).
     */
    public int remaining(User user, Instant now, Kind kind) {
        return remaining(user, utcDay(now), kind);
    }

    /**
     * 오늘 남은 몫 — 화면이 버튼 옆에 그린다. 행이 없으면 아직 아무것도 안 쓴 것이다.
     *
     * <p>{@link #tryConsume}과 같은 이유로 package-private다 — 키 계산을 밖에서 못 하게(운영 코드는
     * 위 {@code Instant} 오버로드만 쓴다).
     */
    int remaining(User user, LocalDate day, Kind kind) {
        int used = usageRepository.findByUserAndUsageDateAndKind(user, day, kind)
                .map(StudyAiUsage::getUsed)
                .orElse(0);
        return Math.max(0, kind.max() - used);
    }
}
