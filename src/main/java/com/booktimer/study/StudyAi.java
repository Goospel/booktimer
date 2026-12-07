package com.booktimer.study;

/**
 * 공부 화면 AI 어댑터들이 <b>공유하는 결과 형(型)</b>.
 *
 * <p>원래 {@link ClaudeStudyAssistant} 안에 중첩돼 있었다. 2026-09-08에 일정 생성이
 * {@link GeminiStudyPlanner}로 떨어져 나가면서 공급자가 둘이 됐고, Gemini 어댑터가
 * {@code ClaudeStudyAssistant.AiResult}를 돌려주는 모양은 읽는 사람을 속인다 — 그래서 여기로 꺼냈다.
 *
 * <p>바깥 이름만 바뀌고 {@code StudyAi.AiResult} · {@code StudyAi.Failure}로 <b>import 형태는 같다</b>.
 * 인스턴스로 만들 것이 없으므로 생성자를 막아 둔다.
 */
public final class StudyAi {

    private StudyAi() {
    }

    /** 실패의 갈래 — 화면 문구와 HTTP 상태가 여기서 갈린다(호출부가 옮긴다). */
    public enum Failure {
        /** 키가 없다(외부에 나가지도 않았다). */
        DISABLED,
        /** 429 — 잠시 후 다시. */
        RATE_LIMITED,
        /** 요청 자체가 거부됐다(사진 형식 등 — 사진 경로가 붙는 판에서 주로 쓰인다). */
        BAD_INPUT,
        /** 그 밖의 장애·파싱 실패·잘린 응답. */
        UNAVAILABLE,
        /**
         * 응답 없이 끝났다(시간 초과 · 연결 끊김) — Claude 어댑터만 낸다. 원가는 보수 추정치를 싣고(서버가 처리했을 수 있다),
         * 하루 몫은 돌려준다(청구가 확정되지 않았다 — AiResult.chargedMicroUsd()). 화면 문구 · 상태는 UNAVAILABLE과 같다.
         */
        NO_RESPONSE
    }

    /**
     * 성공값 또는 실패 사유 — 둘 중 하나만 채워진다.
     *
     * <p>{@code Optional}이 아닌 이유는 <b>왜 실패했는가</b>가 화면 문구를 가르기 때문이다(꺼짐 · 혼잡 ·
     * 장애가 서로 다른 안내다).
     *
     * @param costMicroUsd 이 호출로 Claude 월 예산(ai.AiBudgetService)에 더할 원가 — 실패여도 0이 아닐 수 있다(응답을 받았으면
     *                     과금된다). 일정(Gemini)은 늘 0이다 — 월 예산 밖이다(2026-12-06 결정).
     */
    public record AiResult<T>(T value, Failure failure, long costMicroUsd) {

        public static <T> AiResult<T> ok(T value) {
            return ok(value, 0);
        }

        public static <T> AiResult<T> ok(T value, long costMicroUsd) {
            return new AiResult<>(value, null, costMicroUsd);
        }

        public static <T> AiResult<T> fail(Failure failure) {
            return fail(failure, 0);
        }

        public static <T> AiResult<T> fail(Failure failure, long costMicroUsd) {
            return new AiResult<>(null, failure, costMicroUsd);
        }

        public boolean ok() {
            return failure == null && value != null;
        }

        /**
         * 하루 몫 판정에 쓰는 원가 — 응답으로 <b>확정된</b> 원가다. 응답 없이 끝난 호출(NO_RESPONSE)은 청구가 확정되지 않아 0이다
         * — 그 추정치는 월 누적({@link #costMicroUsd})에만 든다(2026-12-07 Q1 (나) — 사용자가 고른 「응답을 받은 실패」).
         */
        public long chargedMicroUsd() {
            return failure == Failure.NO_RESPONSE ? 0 : costMicroUsd;
        }
    }
}
