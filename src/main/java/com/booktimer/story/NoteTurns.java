package com.booktimer.story;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.Objects;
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

    /**
     * 차례 하나. {@code round} · {@code question} = {@code ai_log rounds[round].questions[question]} — 둘 다 있거나 둘 다 null.
     * {@code at} = 그 글이 생긴 시각(앱 시계 문자열 — 서버는 읽지도 검사하지도 않는다) · {@code prev} = 이전 글(오래된 것부터 — 앱이 만든다,
     * §18.3). 둘은 비면 JSON에서 빠진다 — 이전 글 없는 차례는 PR-S 전과 같은 꼴(REQ-755).
     */
    public record Turn(String text, Integer round, Integer question,
                       @JsonInclude(JsonInclude.Include.NON_EMPTY) String at,
                       @JsonInclude(JsonInclude.Include.NON_EMPTY) List<Version> prev) {
        public Turn {
            text = text == null ? "" : text;
            prev = prev == null ? List.of() : prev.stream().filter(Objects::nonNull).toList();
        }

        /** 이전 글 없는 차례(legacy · null 칸 · 시험) */
        public Turn(String text, Integer round, Integer question) {
            this(text, round, question, null, null);
        }
    }

    /** 이전 글 하나 — n: 0 = 처음 보낸 글 · k = k번째로 고친 글(앱이 매긴다 · 서버는 그대로 둔다). at: 그 글이 생긴 시각(옛 차례면 없음). */
    public record Version(String text, @JsonInclude(JsonInclude.Include.NON_NULL) String at, Integer n) {
        public Version {
            text = text == null ? "" : text;
        }
    }

    /** MEDIUMTEXT(V111) 안 — 이전 글 여유(§18.3 상한 셈). 이보다 큰 문서는 이전 글을 버리고, 그래도 크면 400(REQ-702 · 757). */
    public static final int JSON_MAX_BYTES = 262_144;

    private static final ObjectMapper JSON = JsonMapper.builder().build();
    static final Logger log = LoggerFactory.getLogger(NoteTurns.class); // Story의 상한 물러남 WARN도 같은 로거(len= 꼴)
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

    /**
     * 글마다 앞뒤 공백을 걷고, 한쪽만 있거나 음수인 참조는 둘 다 지운다(글은 남긴다). 이전 글은 빈 항목만 버린다 — 지금 글이 빈 차례(지운
     * 답)는 이전 글과 시각을 모두 버린다(옛 앱이 들고 온 것도 DB에 남지 않게 — REQ-756).
     */
    public NoteTurns normalized() {
        return new NoteTurns(turns.stream().map(t -> {
            boolean ref = t.round() != null && t.question() != null && t.round() >= 0 && t.question() >= 0;
            String text = t.text().strip();
            List<Version> prev = text.isEmpty() ? List.of() : t.prev().stream().filter(v -> !v.text().strip().isEmpty()).toList();
            return new Turn(text, ref ? t.round() : null, ref ? t.question() : null, text.isEmpty() ? null : t.at(), prev);
        }).toList(), unsent.strip());
    }

    /** 모든 차례의 이전 글을 비운다(시각은 둔다) — 상한을 넘은 문서의 물러남(REQ-757). */
    public NoteTurns withoutVersions() {
        return new NoteTurns(turns.stream().map(t -> new Turn(t.text(), t.round(), t.question(), t.at(), null)).toList(), unsent);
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
            return ok ? t : new Turn(t.text(), null, null, t.at(), t.prev()); // 참조만 지우고 이전 글은 둔다(REQ-756)
        }).toList(), unsent);
    }

    public int size() {
        return turns.size();
    }
}
