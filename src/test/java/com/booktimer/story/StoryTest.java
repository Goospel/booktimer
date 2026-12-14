package com.booktimer.story;

import com.booktimer.book.Book;
import com.booktimer.book.BookStatus;
import com.booktimer.user.Role;
import com.booktimer.user.User;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class StoryTest {

    private User author() {
        return User.of("author@booktimer.com", "$2a$10$abcdefghijklmnopqrstuv", "작가", "Asia/Seoul", Role.USER);
    }

    private Book publicBookOf(User owner) {
        Book book = Book.register(owner, "내 책", null, null, null, null, null, BookStatus.READING);
        book.makePublic();
        return book;
    }

    @Test
    @DisplayName("of: 500자 문장 + 팔레트 배경 → 생성된다")
    void of_allowsMaxLengthText() {
        User me = author();
        Book mine = publicBookOf(me);

        Story story = Story.of(me, "가".repeat(500), mine, "night");

        assertThat(story.getText()).hasSize(500);
        assertThat(story.getBgCode()).isEqualTo("night");
        assertThat(story.getBook()).isSameAs(mine);
        assertThat(story.getUser()).isSameAs(me);
    }

    @Test
    @DisplayName("of: 공개 상태의 내 책은 첨부할 수 있다")
    void of_allowsOwnPublicBook() {
        User me = author();
        Book mine = publicBookOf(me);

        Story story = Story.of(me, "인상 깊은 문장", mine, null);

        assertThat(story.getBook()).isSameAs(mine);
    }

    @Test
    @DisplayName("of: bgCode null은 허용한다(기본 배경)")
    void of_allowsNullBgCode() {
        User me = author();

        Story story = Story.of(me, "문장", publicBookOf(me), null);

        assertThat(story.getBgCode()).isNull();
    }

    @Test
    @DisplayName("REQ-210 · of: 책 없는 쪽지는 된다 · 책 없는 옮긴 문장은 거부한다(출처 없는 책 문장 0 — J84)")
    void of_booklessNoteAllowedButNotBooklessQuote() {
        User me = author();

        assertThat(Story.of(me, "책 없는 생각", null, null).getBook()).isNull();
        assertThatThrownBy(() -> Story.of(me, "생각", null, null, "출처 없는 문장"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("REQ-210 · of: 생각 10,200자는 되고 10,201자는 거부한다(J3)")
    void of_textLengthBoundary() {
        User me = author();

        assertThat(Story.of(me, "가".repeat(10_200), publicBookOf(me), null).getText()).hasSize(10_200);
        assertThatThrownBy(() -> Story.of(me, "가".repeat(10_201), publicBookOf(me), null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("REQ-211 · edit: 낡은 판이면 StaleMarginException이고 아무것도 바꾸지 않는다 · 맞는 판이면 +1")
    void edit_checksRevision() {
        User me = author();
        Story s = Story.of(me, "처음", publicBookOf(me), null);

        assertThatThrownBy(() -> s.edit(null, "낡은 판의 덮어쓰기", 1)).isInstanceOf(Story.StaleMarginException.class);
        assertThat(s.getText()).isEqualTo("처음");
        assertThat(s.getRevision()).isZero();
        s.edit(null, "고침", 0);
        assertThat(s.getText()).isEqualTo("고침");
        assertThat(s.getRevision()).isEqualTo(1);
    }

    // ── 여백 채팅 — 차례 문서(설계 2026-12-13-margin-owl-chat · REQ-702 · 704 · 705 · 707) ──────────────

    private static NoteTurns chat(String unsent, String... texts) {
        return new NoteTurns(java.util.Arrays.stream(texts).map(t -> new NoteTurns.Turn(t, null, null)).toList(), unsent);
    }

    @Test
    @DisplayName("REQ-701 · 차례로 고치면 text는 이은 글이고 몸의 text는 무시한다 · turns()가 그 문서를 돌려준다")
    void edit_withTurnsJoinsText() {
        User me = author();
        Story s = Story.of(me, "처음", publicBookOf(me), null);

        s.edit(null, "무시될 글", chat(" 아직 ", " 처음 생각 ", "답"), 0, false);

        assertThat(s.getText()).isEqualTo("처음 생각\n\n답\n\n아직");
        assertThat(s.turns()).isEqualTo(chat("아직", "처음 생각", "답"));
        assertThat(s.getRevision()).isEqualTo(1);
    }

    @Test
    @DisplayName("REQ-704 · 옛 앱이 글을 고치면 차례 구조를 버리고 글은 남긴다")
    void edit_legacyTextChangeDropsTurns() {
        User me = author();
        Story s = Story.of(me, "처음", publicBookOf(me), null);
        s.edit(null, null, chat("", "처음 생각", "답"), 0, false);

        s.edit(null, "처음 생각\n\n답 고침", 1); // 출시본 1.3.4 — turns 없이 이은 글을 고쳐 보낸다

        assertThat(s.getText()).isEqualTo("처음 생각\n\n답 고침");
        assertThat(s.turns()).isEqualTo(NoteTurns.legacy("처음 생각\n\n답 고침"));

        // 버린 구조는 되살아나지 않는다 — 옛 앱이 글을 처음 이은 글로 되돌려도 차례 하나다(문서를 지우지 않고 어긋남 검사에만 기대면
        // 여기서 옛 차례 · 참조가 다시 나온다)
        s.edit(null, "처음 생각\n\n답", 2);
        assertThat(s.turns()).isEqualTo(NoteTurns.legacy("처음 생각\n\n답"));
    }

    @Test
    @DisplayName("REQ-704 · 옛 앱이 옮긴 문장만 고치면 차례 구조를 지킨다")
    void edit_legacyQuoteOnlyChangeKeepsTurns() {
        User me = author();
        Story s = Story.of(me, "처음", publicBookOf(me), null);
        s.edit(null, null, chat("남은 글", "처음 생각", "답"), 0, false);

        s.edit("새로 옮긴 문장", "처음 생각\n\n답\n\n남은 글", 1);

        assertThat(s.getQuote()).isEqualTo("새로 옮긴 문장");
        assertThat(s.turns()).isEqualTo(chat("남은 글", "처음 생각", "답"));
    }

    @Test
    @DisplayName("REQ-705 · 옛 쪽지의 turns()는 글 전체 한 차례 · 빈 글은 0개(읽기만 — 문서를 쓰지 않는다)")
    void turns_legacyNote() {
        User me = author();
        Book book = publicBookOf(me);

        assertThat(Story.of(me, "옛 쪽지 글", book, null).turns()).isEqualTo(chat("", "옛 쪽지 글"));
        assertThat(Story.of(me, "", book, null, "옮긴 문장만").turns()).isEqualTo(chat(""));
    }

    @Test
    @DisplayName("REQ-707 · 차례가 모두 비면 지금과 같은 400 문구 · 판 그대로")
    void edit_allEmptyTurnsIsEmptyNote() {
        User me = author();
        Story s = Story.of(me, "처음", publicBookOf(me), null);

        assertThatThrownBy(() -> s.edit(null, "몸의 글은 무시된다", chat(" ", "", "\n"), 0, false))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("옮긴 문장이나 생각을 하나는 적어 주세요");
        assertThat(s.getRevision()).isZero();
        assertThat(s.getText()).isEqualTo("처음");
    }

    @Test
    @DisplayName("REQ-702 · 제어 문자로 JSON이 262,145바이트면 400(262,144바이트는 된다)")
    void edit_turnsJsonByteCap() {
        User me = author();
        java.util.List<NoteTurns.Turn> turns = new java.util.ArrayList<>(
                java.util.List.of(new NoteTurns.Turn("\u0001".repeat(10_000), null, null))); // JSON에서 한 글자가 6바이트
        // 빈 차례는 글자 수 0 · 목록엔 남는다 — 100개씩 더하고 끝만 하나씩 맞춘다(한 번 직렬화가 26만 바이트라 하나씩이면 5천 번)
        while (bytes(new NoteTurns(turns, "")) < 262_145 - 5_000) {
            for (int i = 0; i < 100; i++) turns.add(new NoteTurns.Turn("", null, null));
        }
        while (bytes(new NoteTurns(turns, "")) < 262_145 - 120) {
            turns.add(new NoteTurns.Turn("", null, null));
        }
        int pad = 262_145 - bytes(new NoteTurns(turns, ""));
        NoteTurns over = new NoteTurns(turns, "a".repeat(pad)); // 이전 글이 없는 문서 — 물러남이 줄여 주지 못한다
        NoteTurns fits = new NoteTurns(turns, "a".repeat(pad - 1));
        assertThat(over.toJson().getBytes(java.nio.charset.StandardCharsets.UTF_8)).hasSize(262_145);
        assertThat(over.text().length()).as("글자 상한 안에서 바이트만 넘는다").isLessThanOrEqualTo(Story.TEXT_MAX);

        Story s = Story.of(me, "처음", publicBookOf(me), null);
        assertThatThrownBy(() -> s.edit(null, null, over, 0, false))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("쪽지가 너무 길어요 — 새 쪽지로 이어 가 주세요");
        assertThat(s.getRevision()).isZero();
        s.edit(null, null, fits, 0, false);
        assertThat(s.turns().unsent()).hasSize(pad - 1);
    }

    private static int bytes(NoteTurns d) {
        return d.toJson().getBytes(java.nio.charset.StandardCharsets.UTF_8).length;
    }

    // ── 이전 글 — 저장 상한과 물러남(설계 2026-12-13-margin-owl-chat §18.3 · PR-S · REQ-757) ─────────────────

    private static final String SENT = "2026-12-13T14:40:00.000Z";
    private static final String NOW = "2026-12-13T15:05:00.000Z";

    private static java.util.List<NoteTurns.Version> versions(int count, int chars) {
        return java.util.stream.IntStream.range(0, count)
                .mapToObj(n -> new NoteTurns.Version(String.valueOf((char) ('가' + n)).repeat(chars), SENT, n)).toList();
    }

    @Test
    @DisplayName("REQ-757 · 이전 글이 든 10만 바이트 문서를 그대로 저장한다")
    void edit_versionsUpTo100kBytesAreKept() {
        User me = author();
        NoteTurns d = new NoteTurns(java.util.List.of(new NoteTurns.Turn("처음 생각", null, null),
                new NoteTurns.Turn("고친 답", 0, 1, NOW, versions(3, 11_000))), "");
        assertThat(bytes(d)).isBetween(99_000, 110_000);

        Story s = Story.of(me, "처음", publicBookOf(me), null);
        s.edit(null, null, d, 0, false);

        assertThat(s.turns()).isEqualTo(d);
        assertThat(s.turns().turns().get(1).prev()).hasSize(3);
        assertThat(s.getText()).isEqualTo("처음 생각\n\n고친 답");
    }

    @Test
    @DisplayName("REQ-757 · 이전 글 때문에 상한을 넘으면 이전 글만 버리고 저장한다(WARN 한 줄 — 바이트 길이만, 글자 0)")
    @org.junit.jupiter.api.extension.ExtendWith(org.springframework.boot.test.system.OutputCaptureExtension.class)
    void edit_versionsOverCapAreDroppedTextKept(org.springframework.boot.test.system.CapturedOutput output) {
        User me = author();
        // 차례 3개 × 이전 글 4개 × 한글 1만 자 ≈ 36만 바이트
        NoteTurns d = new NoteTurns(java.util.List.of(new NoteTurns.Turn("처음 생각", null, null, NOW, versions(4, 10_000)),
                new NoteTurns.Turn("답 하나", 0, 0, NOW, versions(4, 10_000)),
                new NoteTurns.Turn("답 둘", 1, 0, NOW, versions(4, 10_000))), "남은 글");
        assertThat(bytes(d)).isGreaterThan(262_144);

        Story s = Story.of(me, "처음", publicBookOf(me), null);
        s.edit(null, null, d, 0, false);

        assertThat(s.turns()).isEqualTo(new NoteTurns(java.util.List.of(new NoteTurns.Turn("처음 생각", null, null, NOW, null),
                new NoteTurns.Turn("답 하나", 0, 0, NOW, null), new NoteTurns.Turn("답 둘", 1, 0, NOW, null)), "남은 글"));
        assertThat(s.getText()).isEqualTo("처음 생각\n\n답 하나\n\n답 둘\n\n남은 글");
        assertThat(s.getRevision()).isEqualTo(1);
        assertThat(output.getAll()).contains("turns_json versions dropped bytes=" + bytes(d))
                .doesNotContain("가가가").doesNotContain("답 하나").doesNotContain("남은 글");
    }

    @Test
    @DisplayName("of: null·공백만 문장은 거부한다")
    void of_rejectsBlankText() {
        User me = author();
        Book mine = publicBookOf(me);

        assertThatThrownBy(() -> Story.of(me, "   ", mine, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> Story.of(me, null, mine, null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("of: author null은 거부한다")
    void of_rejectsNullAuthor() {
        assertThatThrownBy(() -> Story.of(null, "문장", publicBookOf(author()), null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    /**
     * <b>기대 반전</b>(2026-08-16, 결정 2) — 옛 단언은 「내 책이라도 PRIVATE면 거부」였다.
     * 비공개 책의 여백은 나만 보는 메모이므로 <b>쓸 수 있어야</b> 한다. 남에게 안 보이게 막는 것은
     * 이제 엔티티가 아니라 읽기 게이트의 몫이다({@code StoryService.marginOf} · {@code feedRecent}).
     */
    @Test
    @DisplayName("of: 내 PRIVATE 책에도 글을 남길 수 있다 — 비공개 책 여백 = 나만의 메모(결정 2)")
    void of_allowsPrivateOwnBook() {
        User me = author();
        Book mine = Book.register(me, "비공개 책", null, null, null, null, null, BookStatus.READING); // 기본 PRIVATE

        Story story = Story.of(me, "나만 보는 메모", mine, null);

        assertThat(story.getBook()).isSameAs(mine);
        assertThat(story.getText()).isEqualTo("나만 보는 메모");
    }

    @Test
    @DisplayName("of: 남의 책은 PUBLIC이든 PRIVATE이든 거부한다 — 소유 불변식은 완화 대상이 아니다")
    void of_rejectsOthersBook() {
        User me = author();
        User other = User.of("other@booktimer.com", "$2a$10$abcdefghijklmnopqrstuv", "타인", "Asia/Seoul", Role.USER);
        Book othersPublic = publicBookOf(other);
        Book othersPrivate = Book.register(other, "남의 비공개 책", null, null, null, null, null, BookStatus.READING);

        assertThatThrownBy(() -> Story.of(me, "문장", othersPublic, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> Story.of(me, "문장", othersPrivate, null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("of: 팔레트 밖 bgCode는 거부한다(자유 문자열·hex 주입 차단)")
    void of_rejectsUnknownBgCode() {
        User me = author();
        Book mine = publicBookOf(me);

        assertThatThrownBy(() -> Story.of(me, "문장", mine, "#ff0000"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> Story.of(me, "문장", mine, "neon"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    // ── 인용문 (2026-08-20) — 「책의 문장 + 내 주석」 두 층 ────────────────────────────

    @Test
    @DisplayName("of: 인용은 선택 — 4-arg 오버로드로 남긴 글은 quote가 null")
    void of_quoteIsOptional() {
        User me = author();

        Story story = Story.of(me, "내 생각", publicBookOf(me), null);

        assertThat(story.getQuote()).isNull();
    }

    @Test
    @DisplayName("of: 인용 앞뒤 공백은 잘라 낸다(주석 text와 같은 정규화)")
    void of_stripsQuote() {
        User me = author();

        Story story = Story.of(me, "내 생각", publicBookOf(me), null, "  새는 알에서 나오려고 투쟁한다.  ");

        assertThat(story.getQuote()).isEqualTo("새는 알에서 나오려고 투쟁한다.");
    }

    @Test
    @DisplayName("of: 공백뿐인 인용은 null로 떨어뜨린다 — 빈 문자열이 남으면 카드에 빈 인용선이 그려진다")
    void of_blankQuoteBecomesNull() {
        User me = author();
        Book mine = publicBookOf(me);

        assertThat(Story.of(me, "내 생각", mine, null, "   ").getQuote()).isNull();
        assertThat(Story.of(me, "내 생각", mine, null, "").getQuote()).isNull();
    }

    @Test
    @DisplayName("of: 인용 200자는 허용, 201자는 거부 (경계)")
    void of_quoteLengthBoundary() {
        User me = author();
        Book mine = publicBookOf(me);

        assertThat(Story.of(me, "내 생각", mine, null, "가".repeat(200)).getQuote()).hasSize(200);
        assertThatThrownBy(() -> Story.of(me, "내 생각", mine, null, "가".repeat(201)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("REQ-93 · 인용이 있으면 생각이 비어도 저장한다")
    void of_quoteWithBlankText_savesEmptyText() {
        User me = author();
        Book mine = publicBookOf(me);

        Story spaces = Story.of(me, "  \n ", mine, null, "새는 알에서 나오려고 투쟁한다.");
        Story none = Story.of(me, null, mine, null, "새는 알에서 나오려고 투쟁한다.");

        // 공백 그대로가 아니라 "" — 「생각 빈 여백」 판정(text <> '')이 이 값 하나에 기댄다
        assertThat(spaces.getText()).isEqualTo("");
        assertThat(none.getText()).isEqualTo("");
        assertThat(spaces.getQuote()).isEqualTo("새는 알에서 나오려고 투쟁한다.");
        // 인용 상한은 생각이 비어도 그대로다
        assertThatThrownBy(() -> Story.of(me, "", mine, null, "가".repeat(201)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("REQ-93 · 인용도 생각도 비면 거부한다")
    void of_blankQuoteAndBlankText_rejects() {
        User me = author();
        Book mine = publicBookOf(me);

        assertThatThrownBy(() -> Story.of(me, "   ", mine, null, "   "))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> Story.of(me, null, mine, null, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> Story.of(me, "", mine, null, ""))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("of: 「함께 걸기」는 기본 꺼짐 — 켜는 것은 명시적 행동이어야 한다(소급 노출 0)")
    void of_defaultsToNotShared() {
        User me = author();

        Story story = Story.of(me, "인상 깊은 문장", publicBookOf(me), null);

        assertThat(story.isShared()).isFalse();
    }

    @Test
    @DisplayName("markShared: 켜고 끌 수 있다 — 쓰기 시점엔 책 공개 여부를 검사하지 않는다")
    void markShared_togglesWithoutCheckingBookVisibility() {
        User me = author();
        Book privateBook = Book.register(me, "비공개", null, null, null, null, null, BookStatus.READING);
        Story story = Story.of(me, "나만 보는 메모", privateBook, null);

        story.markShared(true);
        assertThat(story.isShared()).isTrue();

        story.markShared(false);
        assertThat(story.isShared()).isFalse();
    }
}
