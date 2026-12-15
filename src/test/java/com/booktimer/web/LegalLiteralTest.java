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

    /**
     * 응원 · 모임(D1) 시행일(KST) = D1 개정 공지일({@code PrivacyControllerTest.D1_NOTICE}) + 7일 이상
     * (무료 몫을 줄이지 않는 선택 기능 — 사용자 결정 2026-12-15, 설계 2026-12-15-in-app-moim §7.11).
     */
    static final String MOIM_EFFECTIVE = "2026-12-23";

    private static Function<String, String> terms13() {
        return s -> between(s, "<h2>제13조 (모임)", "<h2>제14조");
    }

    private static Function<String, String> section(String start, String end) {
        return s -> between(s, start, end);
    }

    /** REQ-25 — 응원 · 모임 · 앱 안 구매(D1). 정본 문장은 모임 설계 §7.11. */
    static final List<Rule> REQ25_RULES = List.of(
            new Rule("terms 제2조 · 모임", false, section("<h2>제2조", "<h2>제3조"),
                    "모임 — 아이폰 앱에서 운영자가 여는 기수제 글쓰기 모임(" + MOIM_EFFECTIVE + " 시행, 제13조)", true),
            new Rule("terms 제2조 · 개발자 응원하기", false, section("<h2>제2조", "<h2>제3조"),
                    "개발자 응원하기 — 아이폰 앱에서 기능을 주지 않는 선택 구매로 개발자를 응원하는 기능(" + MOIM_EFFECTIVE + " 시행)", true),
            new Rule("terms 제7조 ① · 기본 기능은 무료", false, section("<h2>제7조", "<h2>제8조"),
                    "서비스의 기본 기능은 무료로 제공되며", true),
            new Rule("terms · 옛 문장 「서비스는 무료로 제공되며」 없음", false, s -> s, "서비스는 무료로 제공되며", false),
            new Rule("terms 제7조 ③ · 앱 안 구매는 Apple 절차", false, section("<h2>제7조", "<h2>제8조"),
                    "(" + MOIM_EFFECTIVE + " 시행) 아이폰 앱의 앱 안 구매 — 「개발자 응원하기」(기능을 주지 않는 선택 구매)와 모임 참가권(제13조) — 는"
                            + " Apple의 앱 내 구입으로 이루어지며, 결제와 환불은 Apple의 정책과 절차를 따릅니다. 서비스 제공자는 결제 수단 정보를 받지 않습니다.", true),
            new Rule("지키는 줄 · terms 제10조 ② 대화 문장", false, section("<h2>제10조", "<h2>제11조"),
                    "<li>대화는 무료이며, 유료 기능이나 결제는 없습니다.</li>", true),
            new Rule("terms 제12조 ① · 모임 글은 회원만", false, terms12(),
                    "서비스는 아이폰 앱에서 블로그를 제공합니다. (" + MOIM_EFFECTIVE + " 시행) 모임 글은 그 모임 회원만 읽습니다(제13조).", true),
            new Rule("terms 제13조 · 시행일 머리", false, terms13(),
                    "<strong>시행: " + MOIM_EFFECTIVE + "</strong> — 이 조는 시행일 전에 미리 알려 드리는 내용입니다(제9조).", true),
            new Rule("terms 제13조 ① · 참가권 하나는 한 계정", false, terms13(), "참가권 하나는 한 계정에서만 쓸 수 있습니다.", true),
            new Rule("terms 제13조 ② · Apple 환불 · 취소면 자격 끝", false, terms13(),
                    "Apple이 환불하거나 구매를 취소하면 회원 자격도 끝납니다.", true),
            new Rule("terms 제13조 ② · 모임을 못 열면 환불 요청 안내", false, terms13(),
                    "운영자가 모임을 열지 못하게 되면 Apple에 환불을 요청하는 방법을 안내합니다.", true),
            new Rule("terms 제13조 ③ · 회원만 읽고 옮겨지지 않음", false, terms13(),
                    "모임 글과 댓글은 그 모임 회원만 읽으며, 인용 · 걸기 · 공개 블로그로 옮겨지지 않습니다.", true),
            new Rule("terms 제13조 ③ · 자격이 끝난 회원의 글은 안 보임", false, terms13(),
                    "회원 자격이 끝난 이용자의 모임 글 · 댓글은 다른 회원에게 보이지 않습니다.", true),
            new Rule("terms 제13조 ④ · 제12조 UGC 규칙 적용", false, terms13(),
                    "<li>제12조 ②, ④~⑧이 모임 글에도 적용됩니다.", true),
            new Rule("terms 제13조 ④ · 진행자 차단 예외", false, terms13(),
                    "다만 진행자는 모임 운영을 위해 차단과 관계없이 모임의 모든 글과 댓글을 봅니다. 회원이 진행자를 차단하면 그 회원에게는 진행자의 글과 댓글이 보이지 않습니다.", true),
            new Rule("terms 제13조 ⑤ · 탈퇴하면 글과 그 아래 댓글 삭제", false, terms13(),
                    "회원이 탈퇴하면 그 회원의 모임 글과 그 글에 다른 회원이 단 댓글도 함께 지워집니다.", true),
            // 3.2.2(iv) — 약관 · 처리방침은 앱 소스 밖이라 앱 낱말 가드가 보지 않는다
            new Rule("terms · 「기부」 없음", false, s -> s, "기부", false),
            new Rule("terms · 「후원」 없음", false, s -> s, "후원", false),
            new Rule("privacy · 「기부」 없음", true, s -> s, "기부", false),
            new Rule("privacy · 「후원」 없음", true, s -> s, "후원", false),
            new Rule("privacy 2절 · 모임", true, privacy2(),
                    "<strong>모임</strong> — (" + MOIM_EFFECTIVE + " 시행) 모임에 참가한 경우에만, 참가한 모임과 들어온 경로(앱 안 구매 · 초대 코드 · 운영자 추가) · 시험 계정 여부 · 들어온 시각", true),
            new Rule("privacy 2절 · 앱 안 구매 거래 정보 · 구매 연결값", true, privacy2(),
                    "Apple이 서명해 보낸 거래 정보(거래 번호 · 원 거래 번호 · 상품 · 구매 시각 · 환경 · 환불 · 취소 시각)와, 구매와 계정을 잇기 위해 서비스가 만든 무작위 구매 연결값", true),
            new Rule("privacy 2절 · 응원 거래 알림은 잇지 않고 저장하지 않음", true, privacy2(),
                    "「개발자 응원하기」 구매는 앱이 서비스로 보내지 않으며, Apple이 보내는 거래 알림에 들어 있어도 계정과 잇지 않고 저장하지 않습니다.", true),
            new Rule("privacy 3절 · 모임 운영 · 참가권 확인", true, section("<h2>3.", "<h2>4."),
                    "(" + MOIM_EFFECTIVE + "부터) 모임 운영과 참가권 확인, 환불 · 취소 반영, 같은 참가권을 지금 있는 다른 계정이 쓰는 것을 막기", true),
            new Rule("privacy 4절 · 모임 글은 회원에게만", true, privacy4(),
                    "(" + MOIM_EFFECTIVE + " 시행) 모임 글과 댓글은 그 모임 회원에게만 보입니다.", true),
            new Rule("privacy 5절 · 시행일 머리", true, section("<h2>5.", "<h2>6."),
                    "<strong>모임과 앱 안 구매</strong>(" + MOIM_EFFECTIVE + " 시행) — 모임 회원 정보(참가한 모임 · 들어온 경로 · 시각)는 회원 탈퇴 시 파기합니다.", true),
            new Rule("privacy 5절 · 거래 줄은 탈퇴 시 계정 연결을 끊음", true, section("<h2>5.", "<h2>6."),
                    "탈퇴하면 계정 연결을 끊고 거래 번호 · 상품 · 시각 · 취소 시각만 남겨", true),
            // 사용자 결정 2026-12-15 — 보관 기간은 법령 표준 꼴(탈퇴 시 파기 · 관계 법령이 정한 거래 기록만 그 기간)
            new Rule("privacy 5절 · 거래 정보는 탈퇴 시 지체 없이 파기", true, section("<h2>5.", "<h2>6."),
                    "모임 참가권의 거래 정보는 회원 탈퇴 시 지체 없이 파기합니다.", true),
            new Rule("privacy 5절 · 거래 줄 보관 근거 · 관계 법령", true, section("<h2>5.", "<h2>6."),
                    "다만 전자상거래 등에서의 소비자보호에 관한 법률 제6조와 같은 법 시행령 제6조 등 관계 법령이 보존하도록 정한 거래 기록"
                            + "(대금 결제 및 재화 등의 공급에 관한 기록)은", true),
            new Rule("privacy 5절 · 거래 줄은 그 기간(5년) 동안만", true, section("<h2>5.", "<h2>6."),
                    "그 법령이 정한 기간(<strong>5년</strong>) 동안만 보관한 뒤 파기합니다.", true),
            new Rule("privacy · 옛 문장 「그 모임 방이 남아 있는 동안 보관」 없음", true, s -> s, "그 모임 방이 남아 있는 동안 보관", false),
            new Rule("privacy 5절 · 구매 연결값은 탈퇴 시 파기", true, section("<h2>5.", "<h2>6."),
                    "구매 연결값은 회원 탈퇴 시 계정과 함께 파기합니다", true),
            // 시행 표시가 빠지면 12-16 ~ 12-22에 「지금 이전한다」로 읽힌다 — 선례(6-3 · 6-5절)와 같은 「시행: 」 꼴
            new Rule("privacy 6-6절 · 시행일 머리", true, section("<h2>6-6.", "<h2>7."),
                    "<p><strong>시행: " + MOIM_EFFECTIVE + "</strong> — 이 절은 시행일 전에 미리 알려 드리는 개정 내용이며, 시행일 전에는 아래 이전이 일어나지 않습니다.</p>", true),
            new Rule("privacy 6-6절 · 이전되는 국가 미국", true, section("<h2>6-6.", "<h2>7."),
                    "<strong>이전되는 국가</strong>: 미국", true),
            new Rule("privacy 6-6절 · 이전 일시 및 방법", true, section("<h2>6-6.", "<h2>7."),
                    "<strong>이전 일시 및 방법</strong>: 아이폰 앱에서 모임 참가권을 살 때, 앱이 Apple 구매 창에 함께 넘깁니다.", true),
            new Rule("privacy 6-6절 · 이전 목적", true, section("<h2>6-6.", "<h2>7."),
                    "<strong>이전 목적</strong>: Apple이 서명해 돌려주는 거래 정보에 같은 값을 실어, 그 구매가 어느 계정 것인지 확인합니다.", true),
            new Rule("privacy 6-6절 · 보유 · 이용 기간", true, section("<h2>6-6.", "<h2>7."),
                    "<strong>보유·이용 기간</strong>: Apple이 거래 정보와 함께 보관하는 기간(Apple의 정책에 따릅니다)", true),
            new Rule("privacy 6-6절 · 거부하는 방법 및 그 효과", true, section("<h2>6-6.", "<h2>7."),
                    "<strong>거부하는 방법 및 그 효과</strong>: 참가권을 사지 않으면 넘어가지 않습니다. 넘기지 않고는 유료 모임에 들어갈 수 없습니다 (무료 모임은 해당 없음).", true),
            new Rule("privacy 6-6절 · 이전되는 항목 구매 연결값", true, section("<h2>6-6.", "<h2>7."),
                    "<strong>이전되는 항목</strong>: 구매 연결값(서비스가 계정마다 만든 무작위 값 — 이름 · 메일 · 계정 번호가 아닙니다)", true),
            new Rule("privacy 6-6절 · 이전받는 자 Apple Inc.", true, section("<h2>6-6.", "<h2>7."),
                    "<strong>이전받는 자</strong>: Apple Inc.", true),
            // 6-6절이 위탁(제3호 가목)을 근거로 드니 위탁 표에도 그 업무가 있어야 한다 — 사용자 결정 2026-12-15
            new Rule("privacy 8절 · 위탁 표 Apple 행에 모임 참가권 구매 확인", true, section("<td>Apple Inc.</td>", "</tr>"),
                    "<td>아이폰 앱의 Apple 로그인 인증, (" + MOIM_EFFECTIVE + "부터) 모임 참가권 구매 확인</td>", true),
            new Rule("privacy 8절 · 국외 이전 목록에 6-6절", true, section("<h2>8.", "<h2>9."),
                    MOIM_EFFECTIVE + "부터는 <strong>6-6절</strong>(Apple — 앱 안 구매)이 더해집니다.", true),
            new Rule("privacy 8절 · 국외 이전 근거에 6-6절", true, section("<strong>국외 이전의 근거</strong>", "</p>"),
                    "(" + MOIM_EFFECTIVE + "부터) 6-6절(앱 안 구매)", true),
            new Rule("privacy 8절 · 운영자 메일함 회원 번호", true, section("운영자 메일함의 국외 이전", "</ul>"),
                    "(" + MOIM_EFFECTIVE + "부터) 앱 「문의하기」가 본문에 미리 적는 회원 번호", true));

    /** 공백(줄바꿈 · 들여쓰기)을 한 칸으로 — 문장이 줄을 넘어가도 같은 리터럴로 찾는다. */
    static String squash(String html) {
        return html.replaceAll("\\s+", " ");
    }

    /** @return 지켜지지 않은 규칙 이름(빈 목록 = 전부 지켜짐) */
    static List<String> violations(String privacyHtml, String termsHtml) {
        return violations(RULES, privacyHtml, termsHtml);
    }

    static List<String> violations(List<Rule> rules, String privacyHtml, String termsHtml) {
        String privacy = squash(privacyHtml);
        String terms = squash(termsHtml);
        List<String> broken = new ArrayList<>();
        for (Rule r : rules) {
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

    @Test
    @DisplayName("REQ-25 · 약관 · 처리방침 — 응원 · 모임 · 앱 안 구매 문장이 있고 옛 「서비스는 무료로 제공되며」가 없다 · 제10조 대화 문장은 그대로 · 「기부」 「후원」이 없다(뺀 · 옛 · 바꾼 · 심은 · 다른 조 픽스처는 그 이름을 돌려준다)")
    void req25TipMoimLiterals() throws IOException {
        String privacy = template("privacy.html");
        String terms = template("terms.html");

        assertThat(violations(REQ25_RULES, privacy, terms)).isEmpty();

        // 양성 대조 ① — 새 문장 하나를 뺀 픽스처
        assertThat(violations(REQ25_RULES, privacy.replace("구매 연결값은 회원 탈퇴 시", "구매 연결값은 탈퇴 시"), terms))
                .containsExactly("privacy 5절 · 구매 연결값은 탈퇴 시 파기");
        // ② — 옛 문장으로 되돌린 픽스처: 새 문장 규칙과 옛 문장 없음 규칙이 함께 잡는다
        assertThat(violations(REQ25_RULES, privacy, terms.replace("서비스의 기본 기능은 무료로", "서비스는 무료로")))
                .containsExactlyInAnyOrder("terms 제7조 ① · 기본 기능은 무료", "terms · 옛 문장 「서비스는 무료로 제공되며」 없음");
        // ③ — 지키는 제10조 ② 대화 문장을 바꾼 픽스처
        assertThat(violations(REQ25_RULES, privacy, terms.replace("대화는 무료이며, 유료 기능이나 결제는 없습니다.", "대화는 무료입니다.")))
                .containsExactly("지키는 줄 · terms 제10조 ② 대화 문장");
        // ④ — 금지 낱말을 심은 픽스처(두 문서 각각)
        assertThat(violations(REQ25_RULES, privacy, terms.replace("<h2>제3조", "<p>후원</p><h2>제3조")))
                .containsExactly("terms · 「후원」 없음");
        assertThat(violations(REQ25_RULES, privacy.replace("<h2>3.", "<p>기부</p><h2>3."), terms))
                .containsExactly("privacy · 「기부」 없음");
        // ⑤ — 다른 조에 넣은 픽스처: 제13조 ⑤ 문장을 제12조로 옮기면 제13조 규칙이 잡는다(제13조 구간이 비지 않았다)
        String moved = squash(terms).replace("회원이 탈퇴하면 그 회원의 모임 글과", "회원이 떠나면 그 회원의 모임 글과");
        moved = moved.replace("<h2>제13조 (모임)", "<p>회원이 탈퇴하면 그 회원의 모임 글과 그 글에 다른 회원이 단 댓글도 함께 지워집니다.</p><h2>제13조 (모임)");
        assertThat(violations(REQ25_RULES, privacy, moved)).containsExactly("terms 제13조 ⑤ · 탈퇴하면 글과 그 아래 댓글 삭제");
        // ⑥ — 6-6절 시행 표시를 지운 픽스처
        assertThat(violations(REQ25_RULES, squash(privacy).replace("<strong>시행: " + MOIM_EFFECTIVE + "</strong> — 이 절은", "이 절은"), terms))
                .containsExactly("privacy 6-6절 · 시행일 머리");
        // ⑦ — 5절에 옛 보관 기간 문장을 심은 픽스처 · 위탁 표의 다른 행(Anthropic)으로 업무를 옮긴 픽스처
        assertThat(violations(REQ25_RULES, squash(privacy).replace("<h2>6.", "<p>그 모임 방이 남아 있는 동안 보관합니다.</p><h2>6."), terms))
                .containsExactly("privacy · 옛 문장 「그 모임 방이 남아 있는 동안 보관」 없음");
        String rowMoved = squash(privacy).replace(", (" + MOIM_EFFECTIVE + "부터) 모임 참가권 구매 확인</td>", "</td>")
                .replace("<td>Anthropic PBC</td>", "<td>Anthropic PBC</td><td>아이폰 앱의 Apple 로그인 인증, (" + MOIM_EFFECTIVE + "부터) 모임 참가권 구매 확인</td>");
        assertThat(violations(REQ25_RULES, rowMoved, terms))
                .containsExactly("privacy 8절 · 위탁 표 Apple 행에 모임 참가권 구매 확인");
    }
}
