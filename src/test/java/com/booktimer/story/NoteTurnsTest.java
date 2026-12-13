package com.booktimer.story;

import com.booktimer.story.NoteTurns.Turn;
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
}
