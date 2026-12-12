package com.booktimer.writing;

import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * 한 글이 받은 AI 질문의 기록 — {@code writing_draft.questions_json}의 모양(v1 REQ-46).
 *
 * <p>PR-B는 형만 만든다(늘 빈 기록). 라운드를 채우는 것은 PR-C의 AI 단계다.
 *
 * @param rounds 먼저 받은 것부터 — 비어 있어도 {@code null}이 아니다(화면이 {@code null}을 다루지 않게)
 */
public record QuestionLog(List<Round> rounds) {

    private static final ObjectMapper JSON = JsonMapper.builder().build();

    /**
     * AI 한 번의 결과.
     *
     * @param focus     FOLLOW가 답하던 질문(없으면 {@code null})
     * @param bodyChars 그때 글의 글자 수
     * @param bodyTail  그때 글의 끝 {@link #TAIL_MAX}자 — 앱이 고친 글에서 이 라운드의 경계를 다시 찾는 닻(AI에게는 안 간다). 옛 기록은 {@code null}
     */
    public record Round(Step step, Instant at, String focus, int bodyChars, String bodyTail, List<Question> questions) {
    }

    /** 경계 닻 길이(UTF-16 단위) — 앱 {@code noteParts}가 같은 값을 가정한다. */
    public static final int TAIL_MAX = 16;

    /** 글 끝 {@link #TAIL_MAX}자. 잘린 자리가 대리 쌍 가운데면 낮은 반쪽 하나를 건너뛴다(이모지를 반으로 자르지 않는다). */
    public static String tailOf(String body) {
        int from = Math.max(0, body.length() - TAIL_MAX);
        if (from > 0 && Character.isLowSurrogate(body.charAt(from))) {
            from++;
        }
        return body.substring(from);
    }

    public QuestionLog {
        rounds = rounds == null ? List.of() : List.copyOf(rounds);
    }

    /** {@code null}·빈 값 → 빈 기록. */
    public static QuestionLog parse(String json) {
        if (json == null || json.isBlank()) {
            return new QuestionLog(List.of());
        }
        return JSON.readValue(json, QuestionLog.class);
    }

    public String toJson() {
        return JSON.writeValueAsString(this);
    }

    /** 라운드를 하나 덧붙인 <b>새</b> 기록 — 이 기록은 그대로다. */
    public QuestionLog append(Round r) {
        List<Round> next = new ArrayList<>(rounds);
        next.add(r);
        return new QuestionLog(next);
    }
}
