package com.booktimer.ai;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;

/**
 * Claude 전역 월 원가 상한 — 사고 차단기다. 글쓰기(여백 AI 질문 · 꼬리 질문)와 공부(백지복습 분석 · 사진 글자 읽기)가 한 누적을
 * 나눠 쓴다(2026-12-06). V103 주석의 「공부 AI는 넣지 않는다」는 이 날 뒤집혔다 — 적용된 마이그레이션은 체크섬 때문에 못 고친다.
 * 일정 생성(Gemini)은 세지 않는다.
 *
 * <p>상한이 프로퍼티인 것은 제품 규칙이 아니라 사고 대응 장치라서다. 다만 운영 {@code .env}는 이 env를 싣지 않아
 * ({@code render-env.sh}는 {@code SECRET_MAP}에 있는 SSM 파라미터만 쓴다) 운영 값을 바꾸려면 배포가 필요하다. 당장 멈추는 길은
 * Console에서 키를 끄는 것이다(deploy-aws.md 12-4). 월 키는 UTC다. 트랜잭션을 두르지 않는다 — 리포지터리 메서드가 자기
 * 트랜잭션으로 즉시 커밋해야 동시 요청이 서로의 가산을 본다(StudyAiUsageService와 같은 판단).
 *
 * <p>ponytail: 사전 확인이 「누적 &lt; 상한」 한 번이라 동시에 진행 중인 호출 수만큼 상한을 넘길 수 있다(최대 진행 중 호출 × 약
 * $0.16 — 공부 분석 최악: 입력 약 3.7만 자 + 출력 8,192, 1자 = 1토큰 기준 · 한국어가 더 잘게 쪼개지면 그 이상). 진행 중 호출은
 * 각자 전역 하루 몫을 하나씩 쥐므로 많아야 50개 — 이론상 약 $8, 승인자 1명인 지금은 분석 1 + 사진 읽기 3으로 약 $0.4. 넘침이
 * 문제가 되면 예약(선차감 → 정산)으로.
 */
@Service
public class AiBudgetService {

    private static final Logger log = LoggerFactory.getLogger(AiBudgetService.class);

    private final AiSpendMonthRepository repository;
    private final long capMicroUsd;

    public AiBudgetService(AiSpendMonthRepository repository,
                           @Value("${booktimer.ai.monthly-budget-usd:100}") BigDecimal monthlyBudgetUsd) {
        this.repository = repository;
        this.capMicroUsd = monthlyBudgetUsd.movePointRight(6).longValue();
    }

    /** 이번 UTC 달 누적(micro-USD). */
    public long spent(Instant now) {
        return repository.findBySpendMonth(month(now)).map(AiSpendMonth::getMicroUsd).orElse(0L);
    }

    /**
     * 이번 UTC 달 누적 &lt; 상한인가 — 상한 0이면 늘 {@code false}(전면 차단). 막을 때 경고를 남긴다(전역 하루 상한
     * StudyAiUsageService.tryConsumeBoth와 같은 자리).
     */
    public boolean hasRoom(Instant now) {
        long spent = spent(now);
        if (spent < capMicroUsd) {
            return true;
        }
        log.warn("AI 월 원가 상한 소진 — month={} spent={} cap={} (micro-USD)", month(now), spent, capMicroUsd);
        return false;
    }

    /** 이번 UTC 달 누적에 더한다 — 0 이하는 아무것도 하지 않는다. */
    public void add(Instant now, long microUsd) {
        if (microUsd <= 0) {
            return;
        }
        String month = month(now);
        if (repository.add(month, microUsd) == 1) {
            return;
        }
        // 첫 0은 「그 달 행이 없었다」 — 만들고 다시 더한다. 동시에 만들면 UNIQUE가 하나만 남긴다(T-261).
        try {
            repository.save(AiSpendMonth.of(month));
        } catch (DataAccessException e) {
            log.debug("월 원가 행 생성 경합 — 다시 가산: {}", e.toString());
        }
        repository.add(month, microUsd);
    }

    static String month(Instant now) {
        return YearMonth.from(now.atZone(ZoneOffset.UTC)).toString();
    }
}
