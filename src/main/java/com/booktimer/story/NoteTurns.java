package com.booktimer.story;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * 쪽지의 차례 문서({@code story.turns_json} — 설계 2026-12-13-margin-owl-chat §5.1). 차례 = 보내기 한 번 · {@code unsent} = 아직 안
 * 보낸 입력칸 글. <b>질문 글자는 여기에 없다</b> — {@code ai_log}의 번호만 가리킨다(R-12 · REQ-221). 응답 DTO로도 그대로 쓴다.
 *
 * <p>쪽지의 {@code text}는 늘 {@link #text()} = 차례를 이은 값이다 — 목록 미리보기 · AI 입력 · 블로그 박스 등 {@code text}를 읽는 곳은
 * 바뀌지 않는다. 이 규칙은 앱 {@code lib/chat.ts}의 {@code joinText}와 같다(같은 픽스처 — REQ-713).
 *
 * @param turns  보낸 순서 — <b>줄지 않는다</b>(지운 답은 빈 글로 남는다 — 라운드 {@code after}와 번호가 어긋나지 않게)
 * @param unsent 입력칸에 쓰고 아직 보내지 않은 글(자동저장된다)
 */
public record NoteTurns(List<Turn> turns, String unsent) {

    /** 차례 하나. {@code round} · {@code question} = {@code ai_log rounds[round].questions[question]} — 둘 다 있거나 둘 다 null. */
    public record Turn(String text, Integer round, Integer question) {
        public Turn {
            text = text == null ? "" : text;
        }
    }

    /** MySQL TEXT 상한 — 이보다 큰 문서는 400(제어 문자 폭탄 · 빈 차례 폭탄 — REQ-702). */
    public static final int JSON_MAX_BYTES = 65_535;

    private static final ObjectMapper JSON = JsonMapper.builder().build();
    private static final Logger log = LoggerFactory.getLogger(NoteTurns.class);
    private static final String GAP = "\n\n";

    public NoteTurns {
        turns = turns == null ? List.of() : turns.stream().map(t -> t == null ? new Turn("", null, null) : t).toList();
        unsent = unsent == null ? "" : unsent;
    }

    /** 옛 쪽지(문서 없음) — 글 전체가 차례 하나, 빈 글이면 0개(REQ-705 · Q1 (가)). */
    public static NoteTurns legacy(String text) {
        return new NoteTurns(text == null || text.isEmpty() ? List.of() : List.of(new Turn(text, null, null)), "");
    }

    /** null · 빈 값 · 깨진 JSON → null(깨졌으면 WARN 한 줄 — 길이만, 글자 0 · GET이 500이 되지 않게 — REQ-705). */
    public static NoteTurns parse(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return JSON.readValue(json, NoteTurns.class);
        } catch (JacksonException e) {
            log.warn("turns_json unreadable len={}", json.length());
            return null;
        }
    }

    public String toJson() {
        return JSON.writeValueAsString(this);
    }

    /** 글마다 앞뒤 공백을 걷고, 한쪽만 있거나 음수인 참조는 둘 다 지운다(글은 남긴다). */
    public NoteTurns normalized() {
        return new NoteTurns(turns.stream().map(t -> {
            boolean ref = t.round() != null && t.question() != null && t.round() >= 0 && t.question() >= 0;
            return new Turn(t.text().strip(), ref ? t.round() : null, ref ? t.question() : null);
        }).toList(), unsent.strip());
    }

    /** 빈 차례를 건너뛰고 차례 글과 {@code unsent}를 빈 줄 하나로 잇는다(각각 strip — REQ-701). */
    public String text() {
        return Stream.concat(turns.stream().map(Turn::text), Stream.of(unsent))
                .map(String::strip).filter(s -> !s.isEmpty()).collect(Collectors.joining(GAP));
    }

    /**
     * 그 쪽지 기록에 있는 질문만 가리키게 한다 — 범위 밖 참조만 지우고 글은 남긴다(REQ-703).
     *
     * @param questionsPerRound 라운드마다 질문 수 — writing 패키지에 기대지 않게 개수 목록을 받는다
     */
    public NoteTurns withValidRefs(List<Integer> questionsPerRound) {
        return new NoteTurns(turns.stream().map(t -> {
            Integer r = t.round();
            Integer q = t.question();
            boolean ok = r != null && q != null && r >= 0 && q >= 0 && r < questionsPerRound.size() && q < questionsPerRound.get(r);
            return ok ? t : new Turn(t.text(), null, null);
        }).toList(), unsent);
    }

    public int size() {
        return turns.size();
    }
}
