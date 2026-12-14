package com.booktimer.story;

import com.booktimer.story.NoteTurns.Turn;
import com.booktimer.story.NoteTurns.Version;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 쪽지의 차례 문서(설계 2026-12-13-margin-owl-chat §5.1 · REQ-701 · 702 · 703 · 705 · 713).
 *
 * <p>겨누는 실패: 이은 글({@code text})의 규칙이 앱({@code joinText})과 어긋나 목록 · AI · 블로그가 다른 글을 보는 것, 그 쪽지 기록에 없는
 * 질문을 가리키는 참조가 남는 것, 깨진 JSON 하나가 쪽지 GET을 500으로 만드는 것.
 */
class NoteTurnsTest {

    private static Turn t(String text) {
        return new Turn(text, null, null);
    }

    private static Turn t(String text, Integer round, Integer question) {
        return new Turn(text, round, question);
    }

    private static NoteTurns doc(String unsent, Turn... turns) {
        return new NoteTurns(Arrays.asList(turns), unsent);
    }

    @Test
    @DisplayName("REQ-701 · 차례와 보내지 않은 글을 빈 줄 하나로 잇는다(빈 차례 건너뜀 · 몸의 text 무시)")
    void joinsWithOneBlankLine() {
        NoteTurns d = doc("지금 이걸 쓰면서", t("출근길에 늘 큰길로만 다녔는데"), t("초등학교 뒤 세탁소 골목", 0, 1), t("", 1, 0),
                t("세탁소 아저씨가 아직 계셨으면", 2, 2));

        assertThat(d.text()).isEqualTo("출근길에 늘 큰길로만 다녔는데\n\n초등학교 뒤 세탁소 골목\n\n세탁소 아저씨가 아직 계셨으면\n\n지금 이걸 쓰면서");
        assertThat(doc("", t("하나")).text()).as("unsent가 비면 끝에 빈 줄을 달지 않는다").isEqualTo("하나");
        assertThat(doc("", t(""), t(" "), t("\n")).text()).as("모두 빈 차례면 빈 글").isEmpty();
    }

    /** 앱 {@code lib/chat.ts}의 {@code joinText} 시험이 같은 기대 문자열을 복사해 둔다(PR-2 — 두 시험의 글자가 같아야 한다). */
    @Test
    @DisplayName("REQ-713 · 이은 글 픽스처 3개(빈 차례 · 공백 · unsent만)")
    void sharedFixtures() {
        // ① 빈 차례
        assertThat(doc("", t("처음 생각"), t(""), t("답 하나", 0, 0)).text()).isEqualTo("처음 생각\n\n답 하나");
        // ② 공백 — 글마다 앞뒤만 걷고 가운데 줄바꿈은 둔다
        assertThat(doc("  ", t("  앞뒤 공백  "), t("\n줄바꿈\n낀 답\n", 0, 1)).text()).isEqualTo("앞뒤 공백\n\n줄바꿈\n낀 답");
        // ③ unsent만
        assertThat(doc(" 아직 안 보낸 글 ").text()).isEqualTo("아직 안 보낸 글");
    }

    @Test
    @DisplayName("REQ-702 · normalized: 글마다 앞뒤 공백을 걷고 null은 빈 값 · 빈 목록으로 · 빈 차례는 목록에 남는다")
    void normalizedStripsAndKeepsEmptyTurns() {
        NoteTurns n = new NoteTurns(Arrays.asList(t("  처음  "), t("", 0, 0), null), null).normalized();

        assertThat(n.turns()).containsExactly(t("처음"), t("", 0, 0), t(""));
        assertThat(n.unsent()).isEmpty();
        assertThat(new NoteTurns(null, "  남은 글 ").normalized()).isEqualTo(new NoteTurns(List.of(), "남은 글"));
        assertThat(n.size()).isEqualTo(3);
    }

    @Test
    @DisplayName("REQ-703 · 없는 질문을 가리키는 참조는 지우고 글은 남긴다")
    void invalidRefsAreDroppedTextKept() {
        NoteTurns d = doc("", t("맞는 참조", 0, 5), t("질문 번호 밖", 0, 6), t("라운드 밖", 2, 0), t("둘째 라운드", 1, 2),
                t("한쪽만", null, 1), t("음수", -1, 0), t("음수 질문", 0, -1));

        NoteTurns n = d.normalized().withValidRefs(List.of(6, 3));

        assertThat(n.turns()).containsExactly(t("맞는 참조", 0, 5), t("질문 번호 밖"), t("라운드 밖"), t("둘째 라운드", 1, 2),
                t("한쪽만"), t("음수"), t("음수 질문"));
        assertThat(doc("", t("새 쪽지의 참조", 0, 0)).withValidRefs(List.of()).turns())
                .as("라운드가 없는 쪽지는 참조가 모두 지워진다").containsExactly(t("새 쪽지의 참조"));
    }

    @Test
    @DisplayName("REQ-705 · legacy: 글 전체가 차례 하나 · 빈 글은 0개 · unsent는 빈 값")
    void legacyIsOneTurn() {
        String old = "옛 쪽지 첫 줄\n\n옛 쪽지 둘째 문단";
        assertThat(NoteTurns.legacy(old)).isEqualTo(new NoteTurns(List.of(t(old)), ""));
        assertThat(NoteTurns.legacy("")).isEqualTo(new NoteTurns(List.of(), ""));
        assertThat(NoteTurns.legacy(old).text()).isEqualTo(old);
    }

    @Test
    @DisplayName("REQ-705 · parse: null · 빈 값 · 깨진 JSON은 null(예외 0) · toJson 왕복은 같은 문서")
    void parseIsTolerant() {
        NoteTurns d = doc("남은 글", t("처음"), t("답", 0, 1));

        assertThat(NoteTurns.parse(d.toJson())).isEqualTo(d);
        assertThat(NoteTurns.parse(null)).isNull();
        assertThat(NoteTurns.parse(" ")).isNull();
        assertThat(NoteTurns.parse("{\"turns\":[{\"text\":")).isNull();
        assertThat(NoteTurns.parse("[1,2]")).isNull();
        assertThat(d.toJson()).as("질문 글자 필드가 없다 — 번호만").doesNotContain("questions").contains("\"round\":0", "\"question\":1");
    }

    // ── 이전 글(설계 2026-12-13-margin-owl-chat §18.3 · PR-S · REQ-755 · 756 · 758) ──────────────────────────

    private static final String SENT = "2026-12-13T14:40:00.000Z";
    private static final String NOW = "2026-12-13T15:05:00.000Z";

    private static Version v(String text, String at, Integer n) {
        return new Version(text, at, n);
    }

    @Test
    @DisplayName("REQ-755 · 이전 글 없는 차례의 JSON엔 at · prev 키가 없고 이전 글은 왕복한다")
    void versionsRoundTripAndAbsentKeys() {
        NoteTurns d = doc("남은 글", t("처음"),
                new Turn("고친 답", 0, 1, NOW, List.of(v("처음 보낸 답", SENT, 0), v("시각 없는 옛 답", null, 1))));

        assertThat(NoteTurns.parse(d.toJson())).isEqualTo(d);
        assertThat(NoteTurns.parse(d.toJson()).turns().get(1).prev()).extracting(Version::text)
                .containsExactly("처음 보낸 답", "시각 없는 옛 답");
        assertThat(d.toJson()).as("시각 없는 이전 글엔 at 키가 없다").contains("{\"text\":\"시각 없는 옛 답\",\"n\":1}")
                .contains("\"at\":\"" + NOW + "\"");
        assertThat(doc("", t("처음"), t("답", 0, 1)).toJson()).as("이전 글 없는 문서 — 지금 꼴 그대로")
                .doesNotContain("\"at\"").doesNotContain("\"prev\"")
                .isEqualTo("{\"turns\":[{\"text\":\"처음\",\"round\":null,\"question\":null},"
                        + "{\"text\":\"답\",\"round\":0,\"question\":1}],\"unsent\":\"\"}");
    }

    @Test
    @DisplayName("REQ-706 · 모르는 키가 문서 · 차례 · 이전 글 어디에 있어도 읽고 글을 지킨다(되돌리기 안전)")
    void readsUnknownKeysAtEveryLevel() {
        String future = "{\"turns\":[{\"text\":\"고친 답\",\"round\":0,\"question\":1,\"at\":\"" + NOW + "\",\"mood\":\"x\","
                + "\"prev\":[{\"text\":\"처음 보낸 답\",\"at\":\"" + SENT + "\",\"n\":0,\"source\":\"ai\"}]}],"
                + "\"unsent\":\"남은 글\",\"version\":3}";

        assertThat(NoteTurns.parse(future))
                .isEqualTo(doc("남은 글", new Turn("고친 답", 0, 1, NOW, List.of(v("처음 보낸 답", SENT, 0)))));
    }

    @Test
    @DisplayName("REQ-756 · 참조를 지워도 이전 글은 남는다")
    void refsDroppedVersionsKept() {
        List<Version> prev = List.of(v("처음 보낸 답", SENT, 0));
        NoteTurns d = doc("", new Turn("고친 답", 0, 1, NOW, prev), new Turn("한쪽만", null, 1, NOW, prev));

        assertThat(d.withValidRefs(List.of()).turns())
                .containsExactly(new Turn("고친 답", null, null, NOW, prev), new Turn("한쪽만", null, null, NOW, prev));
        assertThat(d.normalized().turns())
                .containsExactly(new Turn("고친 답", 0, 1, NOW, prev), new Turn("한쪽만", null, null, NOW, prev));
    }

    @Test
    @DisplayName("REQ-756 · 지운 답은 이전 글과 시각도 버린다(옛 앱이 들고 온 것도)")
    void deletedAnswerDropsVersions() {
        NoteTurns n = doc("", new Turn("  ", 0, 1, NOW, List.of(v("처음 보낸 답", SENT, 0)))).normalized();

        assertThat(n.turns().get(0).at()).isNull();
        assertThat(n.turns().get(0).prev()).isEmpty();
        assertThat(n.toJson()).doesNotContain("처음 보낸 답").doesNotContain(NOW);
        assertThat(n.turns()).containsExactly(t("", 0, 1));
    }

    @Test
    @DisplayName("REQ-756 · 이전 글의 null · 빈 항목은 버린다")
    void blankVersionsDropped() {
        NoteTurns n = doc("", new Turn("답", null, null, NOW,
                Arrays.asList(v("처음", SENT, 0), null, v("  ", null, 1), v(null, null, 2), v("둘째", null, 3)))).normalized();

        assertThat(n.turns().get(0).prev()).containsExactly(v("처음", SENT, 0), v("둘째", null, 3));
        assertThat(n.turns().get(0).at()).isEqualTo(NOW);
    }

    @Test
    @DisplayName("REQ-758 · 이은 글은 이전 글을 싣지 않는다")
    void joinedTextIgnoresVersions() {
        NoteTurns d = doc("남은 글", t("처음"), new Turn("지금 글", 0, 0, NOW, List.of(v("이전글표지", SENT, 0))));

        assertThat(d.text()).isEqualTo("처음\n\n지금 글\n\n남은 글").doesNotContain("이전글표지");
        assertThat(d.normalized().text()).isEqualTo(d.text());
    }
}
