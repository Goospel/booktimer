package com.booktimer.writing;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * 질문 기록({@code writing_draft.questions_json})의 모양 — PR-B는 형만 만들고(늘 빈 기록) PR-C가 채운다(REQ-46).
 *
 * <p>겨누는 실패: 아직 AI를 한 번도 부르지 않은 글(질문 기록 {@code null})이 화면에서 {@code null}로 새는 것,
 * 그리고 라운드를 덧붙이는 쪽이 이전 기록을 제자리에서 바꿔 「저장 전 실패」가 반쯤 바뀐 기록을 남기는 것.
 */
class QuestionLogTest {

    private static final QuestionLog.Round ROUND = new QuestionLog.Round(Step.ASK,
            Instant.parse("2026-11-23T01:02:03Z"), null, 10, "처음 쓴 본문입니다",
            List.of(new Question("이 문장에서 무엇이 떠올랐나요?", "새는 알에서"), new Question("왜 그랬을까요?", null)));

    @Test
    @DisplayName("parse: null·빈 값은 라운드가 빈 기록이다")
    void parseNullOrBlankIsEmpty() {
        assertThat(QuestionLog.parse(null).rounds()).isEmpty();
        assertThat(QuestionLog.parse("").rounds()).isEmpty();
        assertThat(QuestionLog.parse("  ").rounds()).isEmpty();
    }

    @Test
    @DisplayName("toJson → parse 왕복이 같은 기록을 돌려준다")
    void roundTrip() {
        QuestionLog log = QuestionLog.parse(null).append(ROUND);

        String json = log.toJson();

        assertThat(json).contains("\"rounds\"", "\"ASK\"", "새는 알에서", "\"bodyTail\":\"처음 쓴 본문입니다\"");
        assertThat(QuestionLog.parse(json)).isEqualTo(log);
    }

    @Test
    @DisplayName("append는 새 기록을 돌려주고 원래 기록은 그대로다(불변)")
    void appendIsImmutable() {
        QuestionLog empty = QuestionLog.parse(null);

        QuestionLog one = empty.append(ROUND);
        QuestionLog two = one.append(new QuestionLog.Round(Step.FOLLOW, Instant.parse("2026-11-23T02:00:00Z"),
                "왜 그랬을까요?", 42, null, List.of(new Question("그때 누가 있었나요?", null))));

        assertThat(empty.rounds()).isEmpty();
        assertThat(one.rounds()).containsExactly(ROUND);
        assertThat(two.rounds()).hasSize(2).first().isEqualTo(ROUND);
        assertThat(two.rounds().get(1).step()).isEqualTo(Step.FOLLOW);
    }

    // ── REQ-680 · 681 경계 닻 bodyTail ─────────────────────────────────────────

    @Test
    @DisplayName("REQ-680 · tailOf — 16자 이하는 통째 · 17자부터 끝 16자 · 빈 글은 \"\"")
    void tailOfKeepsLast16() {
        assertThat(QuestionLog.tailOf("")).isEqualTo("");
        assertThat(QuestionLog.tailOf("처음 쓴 본문입니다")).isEqualTo("처음 쓴 본문입니다");
        assertThat(QuestionLog.tailOf("0123456789abcdef")).isEqualTo("0123456789abcdef");
        assertThat(QuestionLog.tailOf("x0123456789abcdef")).isEqualTo("0123456789abcdef");
    }

    @Test
    @DisplayName("REQ-680 · tailOf — 잘린 자리가 대리 쌍 가운데면 낮은 반쪽을 건너뛴다")
    void tailOfSkipsLowSurrogate() {
        assertThat(QuestionLog.tailOf("😀" + "b".repeat(15))).isEqualTo("b".repeat(15)); // 17단위 — 자리 1이 낮은 반쪽
        assertThat(QuestionLog.tailOf("a😀" + "b".repeat(14))).isEqualTo("😀" + "b".repeat(14)); // 양성 대조 — 자리 1이 높은 반쪽이면 통째
    }

    @Test
    @DisplayName("REQ-681 · bodyTail 없는 옛 JSON은 null로 읽히고 나머지는 그대로")
    void oldJsonReadsNullTail() {
        String old = "{\"rounds\":[{\"step\":\"ASK\",\"at\":\"2026-11-23T01:02:03Z\",\"focus\":null,\"bodyChars\":10,"
                + "\"questions\":[{\"text\":\"이 문장에서 무엇이 떠올랐나요?\",\"anchor\":\"새는 알에서\"},{\"text\":\"왜 그랬을까요?\",\"anchor\":null}]}]}";

        assertThat(QuestionLog.parse(old).rounds()).containsExactly(new QuestionLog.Round(ROUND.step(), ROUND.at(),
                ROUND.focus(), ROUND.bodyChars(), null, ROUND.questions()));
    }

    /** bodyTail 이전 서버의 레코드 꼴 — 서버를 되돌렸을 때 새 기록을 이 꼴로 읽는다. */
    record OldRound(Step step, Instant at, String focus, int bodyChars, List<Question> questions) {
    }

    record OldLog(List<OldRound> rounds) {
    }

    @Test
    @DisplayName("REQ-681 · 새 JSON을 옛 꼴 레코드로 읽어도 실패하지 않는다(모르는 필드에 실패하는 매퍼는 던진다 — 양성 대조)")
    void newJsonReadsWithOldShape() {
        String json = QuestionLog.parse(null).append(ROUND).toJson();

        OldLog old = JsonMapper.builder().build().readValue(json, OldLog.class); // QuestionLog.JSON과 같은 기본 매퍼
        assertThat(old.rounds()).containsExactly(new OldRound(ROUND.step(), ROUND.at(), ROUND.focus(), ROUND.bodyChars(),
                ROUND.questions()));
        assertThatThrownBy(() -> JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build()
                .readValue(json, OldLog.class)).hasMessageContaining("bodyTail");
        // 위 기본 매퍼 가정이 운영 매퍼에도 참인지 — QuestionLog.parse가 모르는 필드를 넘긴다(되돌린 서버가 읽는 길)
        assertThat(QuestionLog.parse(json.replace("\"bodyTail\"", "\"laterField\"")).rounds()).hasSize(1);
    }
}
