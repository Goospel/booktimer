package com.booktimer.web;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 처리방침 · 약관의 PR-M 문장 가드(REQ-85) — 리터럴을 문서 전체가 아니라 <b>그 절 · 조 머리 사이</b>에서 찾는다.
 * 다른 절에 들어간 문장은 통과하지 못한다. 스프링 컨텍스트 없이 실제 템플릿 원본을 읽는다.
 *
 * <p>가드가 망가져 늘 빈 목록을 내는 것을 막으려고 같은 판정에 심은 픽스처(하나를 뺀 것 · 다른 조에 넣은 것 · 옛 문장을 심은 것)를
 * 넣어 그 규칙 이름이 나오는지 먼저 단언한다(양성 대조).
 */
class LegalLiteralTest {

    /** 판정 하나 — 이름 · 문서 · 그 문서에서 찾을 구간 · 있어야(또는 없어야) 할 리터럴. */
    record Rule(String name, boolean privacy, Function<String, String> section, String literal, boolean mustExist) {
    }

    static String between(String s, String start, String end) {
        int from = s.indexOf(start);
        if (from < 0) return "";
        int to = s.indexOf(end, from + start.length());
        return to < 0 ? "" : s.substring(from, to);
    }

    /** 제3조의 n번째 항(1부터) — {@code <li>}로 자른다. */
    static String article3Item(String terms, int n) {
        String[] items = between(terms, "<h2>제3조", "<h2>제4조").split("<li>", -1);
        return items.length > n ? items[n] : "";
    }

    private static Function<String, String> privacy2() {
        return s -> between(s, "<h2>2.", "<h2>3.");
    }

    /**
     * 블로그 각주(올빼미의 질문) 시행일(KST) = R-12 개정 공지일 + 31일 이상(설계 2026-12-13-margin-owl-chat Q2).
     * 공지일({@code PrivacyControllerTest.R12_NOTICE})이 밀리면 함께 다시 센다. PR-5의 {@code BlogFootnotes.FROM}도 이 날이다.
     */
    static final String FOOTNOTE_EFFECTIVE = "2027-01-15";

    private static Function<String, String> privacy4() {
        return s -> between(s, "<h2>4.", "<h2>5.");
    }

    private static Function<String, String> terms12() {
        return s -> between(s, "<h2>제12조", "<h2>제13조");
    }

    static final List<Rule> RULES = List.of(
            new Rule("privacy 2절 · 카카오 로그인 식별자", true, privacy2(), "카카오 로그인 식별자", true),
            new Rule("privacy 2절 · 구글 로그인 식별자", true, privacy2(), "구글 로그인 식별자", true),
            new Rule("privacy 2절 · 같은 이메일의 웹 계정", true, privacy2(), "같은 이메일의 웹 계정", true),
            new Rule("privacy 2절 · 처음 로그인한 구글 계정", true, privacy2(), "처음 로그인한 구글 계정", true),
            new Rule("privacy 2절 · 구글 워크스페이스 주소", true, privacy2(), "구글 워크스페이스 주소", true),
            new Rule("privacy 2절 · 옛 문장 「만 전달받아」 없음", true, privacy2(), "만 전달받아", false),
            new Rule("privacy 6-4절 · 650 Industries", true, s -> between(s, "<h2>6-4.", "<h2>7."), "650 Industries", true),
            new Rule("privacy 8절 · 주식회사 카카오", true, s -> between(s, "<h2>8.", "<h2>9."), "주식회사 카카오", true),
            new Rule("privacy 8절 · 650 Industries", true, s -> between(s, "<h2>8.", "<h2>9."), "650 Industries", true),
            new Rule("terms 제2조 · 아이패드", false, s -> between(s, "<h2>제2조", "<h2>제3조"), "아이패드", true),
            new Rule("terms 제3조 ② · 카카오 로그인 계정", false, s -> article3Item(s, 2), "카카오 로그인 계정", true),
            new Rule("terms 제3조 ② · 같은 이메일", false, s -> article3Item(s, 2), "같은 이메일", true),
            new Rule("terms 제3조 ② · 처음 로그인한 구글 계정", false, s -> article3Item(s, 2), "처음 로그인한 구글 계정", true),
            new Rule("terms 제3조 ② · 구글 워크스페이스 주소", false, s -> article3Item(s, 2), "구글 워크스페이스 주소", true),
            new Rule("terms 제3조 ④ · 구글로 다시 확인", false, s -> article3Item(s, 4), "구글로 다시 확인", true),
            new Rule("terms 제3조 ④ · 구글 워크스페이스 주소", false, s -> article3Item(s, 4), "구글 워크스페이스 주소", true),
            // REQ-738 — 블로그 각주(올빼미의 질문): 글쓴이가 고른 것만(Q4 기본 끔) 공개 · AI 표시 · 글과 함께 보관
            new Rule("terms 제11조 · 각주로 넣기로 고른 올빼미의 질문", false, s -> between(s, "<h2>제11조", "<h2>제12조"),
                    "(" + FOOTNOTE_EFFECTIVE + " 시행) 글쓴이가 올리기 전에 각주로 넣기로 고른 「올빼미의 질문」(그 글을 쓰며 받은 AI 질문)은 읽는 화면에도 보입니다", true),
            new Rule("terms 제11조 · 각주로 넣은 질문의 AI 표시", false, s -> between(s, "<h2>제11조", "<h2>제12조"),
                    "(" + FOOTNOTE_EFFECTIVE + " 시행) 각주로 넣은 질문에는 AI가 만든 것이라는 표시가 붙으며", true),
            new Rule("terms 제12조 ① · 인용하거나 각주로 넣기로 고른 부분만", false, terms12(),
                    "블로그 글에 인용하거나 (" + FOOTNOTE_EFFECTIVE + " 시행) 각주로 넣기로 고른 부분만 공개됩니다", true),
            new Rule("terms 제12조 ① · 옛 문장 「인용한 부분만 공개」 없음", false, terms12(), "블로그 글에 인용한 부분만 공개됩니다", false),
            new Rule("privacy 4절 · 각주로 넣기로 고른 올빼미의 질문", true, privacy4(),
                    "(" + FOOTNOTE_EFFECTIVE + " 시행) 글쓴이가 올리기 전에 각주로 넣기로 고른 「올빼미의 질문」(그 글을 쓰며 받은 AI 질문과 받은 날짜)", true),
            new Rule("privacy 4절 · 인용하거나 각주로 넣은 부분만", true, privacy4(), "블로그 글에 인용하거나 각주로 넣은 부분만 공개됩니다", true),
            new Rule("privacy 4절 · 옛 문장 「인용한 부분만 공개」 없음", true, privacy4(), "블로그 글에 인용한 부분만 공개됩니다", false),
            new Rule("privacy 5절 · 각주로 넣은 질문은 글과 함께 파기", true, s -> between(s, "<h2>5.", "<h2>6."),
                    "다만 (" + FOOTNOTE_EFFECTIVE + " 시행) 블로그 글에 각주로 넣은 질문은 그 글의 일부로 남아, 그 글을 지우거나 회원 탈퇴할 때 파기합니다", true),
            new Rule("privacy 6-3절 · 각주로 넣은 질문은 글과 함께 파기", true, s -> between(s, "<h2>6-3.", "<h2>6-4."),
                    "(" + FOOTNOTE_EFFECTIVE + " 시행) 블로그 글에 각주로 넣은 질문은 그 글의 일부로 남아 그 글을 지우거나 회원 탈퇴할 때 파기합니다(5절)", true),
            new Rule("privacy 2절 · 블로그 글에 넣은 각주", true, privacy2(),
                    "(" + FOOTNOTE_EFFECTIVE + " 시행) 글에 넣은 각주(올빼미의 질문과 받은 날짜)", true),
            new Rule("privacy 4절 · 각주 질문에 다른 쪽지 문장이 들 수 있음", true, privacy4(),
                    "각주로 넣은 질문에는 같은 책의 다른 쪽지 문장이 따옴표째 들어 있을 수 있습니다", true),
            // REQ-755 · Q8 (가) — 쪽지 차례의 이전 글(여백 채팅 PR-S · 즉시)
            new Rule("privacy 2절 · 쪽지 차례의 쓴 시각 · 이전 글", true, privacy2(),
                    "쪽지를 공유(내보내기)한 시각, 쪽지 차례마다 쓴 시각, 고친 글의 고치기 전 글(이전 글)과 그 글을 쓴 시각, 쪽지에서 쓴 AI의", true),
            // 지키는 줄 — 11/23 시행 공지와 그 조각들은 이 PR이 한 글자도 바꾸지 않는다
            new Rule("지키는 줄 · privacy 6-3절 시행일", true, s -> between(s, "<h2>6-3.", "<h2>6-4."), "시행: 2026-11-23", true),
            new Rule("지키는 줄 · privacy 10-21 개정 공지", true, s -> s,
                    "<p class=\"legal-date\">시행일: 2026-06-03 · 2026-10-21 개정 공지 — 2절 Apple 로그인 식별자·여백·앱 글쓰기(즉시, 그중 AI 질문은 2026-11-23 시행) ·"
                            + " 3절 여백·앱 글쓰기 이용 목적 · 6-3절 신설 · 5절 앱 글 보관(즉시, 받은 질문은 2026-11-23 시행) ·"
                            + " 8절 위탁 표에 Apple 로그인 인증(즉시)과 Anthropic의 앱 글쓰기 질문(2026-11-23 시행) 추가</p>", true),
            new Rule("지키는 줄 · terms 10-21 개정 공지", false, s -> s,
                    "<p class=\"legal-date\">시행일: 2026-08-09 · 2026-10-21 개정 공지 — 제11조 생성형 AI 기능 신설(2026-11-23 시행), 문의를 제12조로 이동,"
                            + " 제2조 아이폰 앱·제3조 구글·Apple 로그인 계정(즉시)</p>", true),
            new Rule("지키는 줄 · privacy 2절 AI 질문", true, privacy2(), "(2026-11-23 시행) 그 글에 대해 받은 AI 질문", true),
            new Rule("지키는 줄 · privacy 8절 6-3절", true, s -> between(s, "<h2>8.", "<h2>9."), "2026-11-23부터는 <strong>6-3절</strong>", true));

    /** 공백(줄바꿈 · 들여쓰기)을 한 칸으로 — 문장이 줄을 넘어가도 같은 리터럴로 찾는다. */
    static String squash(String html) {
        return html.replaceAll("\\s+", " ");
    }

    /** @return 지켜지지 않은 규칙 이름(빈 목록 = 전부 지켜짐) */
    static List<String> violations(String privacyHtml, String termsHtml) {
        String privacy = squash(privacyHtml);
        String terms = squash(termsHtml);
        List<String> broken = new ArrayList<>();
        for (Rule r : RULES) {
            boolean found = r.section().apply(r.privacy() ? privacy : terms).contains(r.literal());
            if (found != r.mustExist()) broken.add(r.name());
        }
        return broken;
    }

    private static String template(String name) throws IOException {
        return new ClassPathResource("templates/" + name).getContentAsString(StandardCharsets.UTF_8);
    }

    @Test
    @DisplayName("REQ-85 · REQ-738 · 처리방침·약관의 그 절·조 안에 블로그 각주(올빼미의 질문)의 수집·공개·보관·AI 표시 문장과 시행일이 있고, 그 절·조 안에 카카오·구글 식별자·Expo·같은 이메일·처음 로그인한 구글 계정·구글 워크스페이스 주소·구글로 다시 확인·아이패드 문장이 있고 옛 문장 「만 전달받아」가 없으며 지키는 줄 넷이 그대로다(뺀 픽스처·다른 조 픽스처·옛 문장 픽스처는 그 이름을 돌려준다)")
    void legalLiteralsInTheirSections() throws IOException {
        String privacy = template("privacy.html");
        String terms = template("terms.html");

        assertThat(violations(privacy, terms)).isEmpty();

        // 양성 대조 ① — 하나를 뺀 픽스처
        assertThat(violations(privacy.replace("카카오 로그인 식별자", "카카오 식별값"), terms))
                .containsExactly("privacy 2절 · 카카오 로그인 식별자");
        // ② — 다른 조에 넣은 픽스처: 제3조 ④의 문장을 ⑤로 옮기면 ④ 규칙이 잡는다
        String moved = squash(terms).replace("구글로 다시 확인", "구글 확인");
        moved = moved.replace("그 밖의 계정은 토스 연결만 해제됩니다.", "그 밖의 계정은 토스 연결만 해제됩니다. 구글로 다시 확인");
        assertThat(violations(privacy, moved)).containsExactly("terms 제3조 ④ · 구글로 다시 확인");
        // ③ — 옛 문장을 심은 픽스처
        String planted = squash(privacy).replace("<h2>3.", "<p>이메일과 이름만 전달받아</p><h2>3.");
        assertThat(violations(planted, terms)).containsExactly("privacy 2절 · 옛 문장 「만 전달받아」 없음");
        // ④ — 지키는 줄을 건드린 픽스처
        assertThat(violations(privacy, terms.replace("2026-10-21 개정 공지 — 제11조", "2026-10-23 개정 공지 — 제11조")))
                .containsExactly("지키는 줄 · terms 10-21 개정 공지");
        // ⑤ — 지키는 공지 문단의 꼬리(둘째 줄 이후)만 바꾼 픽스처
        assertThat(violations(privacy, terms.replace("제3조 구글·Apple 로그인 계정(즉시)", "제3조 구글·Apple·카카오 로그인 계정(즉시)")))
                .containsExactly("지키는 줄 · terms 10-21 개정 공지");
        assertThat(violations(privacy.replace("Anthropic의 앱 글쓰기 질문(2026-11-23 시행) 추가", "Anthropic의 앱 글쓰기 질문·카카오(2026-11-23 시행) 추가"), terms))
                .containsExactly("지키는 줄 · privacy 10-21 개정 공지");
        // ⑥ — 6-3절 구간은 6-4절 머리에서 끝난다: 시행일이 6-4절로 옮겨 가면 잡는다
        String shifted = squash(privacy).replace("시행: 2026-11-23", "시행: 곧");
        shifted = shifted.replace("<h2>7.", "<p>시행: 2026-11-23</p><h2>7.");
        assertThat(violations(shifted, terms)).containsExactly("지키는 줄 · privacy 6-3절 시행일");
        // ⑦ REQ-738 — 각주 문장을 옛 문장으로 되돌린 픽스처: 새 문장 규칙과 옛 문장 없음 규칙이 함께 잡는다(4절 · 제12조 구간이 비지 않았다)
        assertThat(violations(squash(privacy).replace("인용하거나 각주로 넣은 부분만", "인용한 부분만"), terms))
                .containsExactlyInAnyOrder("privacy 4절 · 인용하거나 각주로 넣은 부분만", "privacy 4절 · 옛 문장 「인용한 부분만 공개」 없음");
        assertThat(violations(privacy, squash(terms).replace("인용하거나 (" + FOOTNOTE_EFFECTIVE + " 시행) 각주로 넣기로 고른 부분만", "인용한 부분만")))
                .containsExactlyInAnyOrder("terms 제12조 ① · 인용하거나 각주로 넣기로 고른 부분만", "terms 제12조 ① · 옛 문장 「인용한 부분만 공개」 없음");
    }
}
