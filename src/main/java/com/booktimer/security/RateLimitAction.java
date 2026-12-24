package com.booktimer.security;

import java.time.Duration;

/**
 * 레이트리밋 대상 액션과 액션별 한도(고정 윈도우) — 스팸 팔로우·검색 크롤링·신고 남용 방어 (sns-design §7.5·§9).
 *
 * <p>한도는 "정상 사용자가 한 윈도우에 이만큼 쓸 일은 없다" 수준으로 넉넉히 잡아 일반 사용은 막지 않고
 * 자동화/스팸만 거른다. 검색은 열거·크롤링 완화가 목적이라 분당으로, 신고는 빈도가 낮아 시간당으로 둔다.
 */
public enum RateLimitAction {

    FOLLOW(30, Duration.ofMinutes(1)),
    SEARCH(20, Duration.ofMinutes(1)),
    RECOMMEND(20, Duration.ofMinutes(1)),
    REPORT(10, Duration.ofHours(1)),
    /**
     * 여백 쪽지 <b>만들기</b>(웹 {@code POST /api/stories} · 앱 {@code POST /api/app/margins}). 고치기는 걸지 않는다.
     * 시간당 10 → 30(2026-10-30 책생글 M1 — J7): 여백은 「마음껏 끄적이는」 자리라(D8) 짧은 쪽지를 몰아 쓰는 것이 정상이다.
     */
    STORY_CREATE(30, Duration.ofHours(1)),

    /**
     * 공부 필기 <b>생성</b>({@code POST /api/study/notes}). 갱신·삭제·조회에는 걸지 않는다 — 자동저장이
     * 1.5초마다 두드리는 문이라 걸면 정상 사용이 막힌다.
     *
     * <p>겨누는 것은 악의보다 <b>클라이언트 버그</b>다: 필기 자동저장은 「첫 비공백 본문에서 생성, 이후
     * {@code /{id}}로 갱신」이라는 순수 클라 상태기계라, id 배선이 어긋나면 디바운스마다 새 행이 생긴다
     * (분당 약 40행). 서버엔 멱등도 자연 상한도 없고({@code study_recall}의 {@code UNIQUE(user, date)} 같은
     * 것이 없다) 목록은 페이징도 없어, 그 사용자의 목록 왕복이 끝없이 커진다.
     *
     * <p><b>옛 여백 글 상한(시간당 10)보다 넉넉했던 이유</b>(여백도 2026-10-30부터 30이다): 필기는 한 공부 세션에 1~3장, 하루 5~10장이 정상이고
     * 여러 책을 오가면 더 는다. 시간당 30이면 그 위로 넉넉하고, 위의 분당 40행 폭주는 1분 안에 걸린다.
     */
    STUDY_NOTE_CREATE(30, Duration.ofHours(1)),

    /**
     * 블로그 초안 <b>만들기</b>({@code POST /api/app/blog/posts} — 책생글 B1a). 저장에는 걸지 않는다(올리기는 {@link #BLOG_PUBLISH}).
     * 까닭은 {@link #STUDY_NOTE_CREATE}와 같다: 「첫 저장 때 행」은 순수 클라 상태기계라 id 배선이 어긋나면 디바운스마다 새
     * 1만 자 행이 생긴다(A4). E2 뒤엔 허용 목록이 {@code *}라 아무나 부를 수 있다(비평 SEC-7).
     */
    BLOG_DRAFT_CREATE(30, Duration.ofHours(1)),

    /**
     * 블로그 문장 댓글 쓰기(B2a · J63) — 허용 목록 · 첫 설정 뒤 첫 줄이라 실패한 시도도 센다(도배 방어). 지우기 · 읽기에는 걸지 않는다.
     */
    BLOG_COMMENT(20, Duration.ofHours(1)),

    /**
     * 블로그 올리기(B2a · J63) — <b>검사를 다 지난 뒤에만 센다</b>(낡은 판 409 · 걸러내기 400으로 고치며 다시 누른 시도가 하루 몫을
     * 깎지 않게). 인메모리라 「잠금이 첫 DB 문장」 규칙과 부딪히지 않는다.
     */
    BLOG_PUBLISH(10, Duration.ofDays(1)),

    /**
     * 공부 필기 <b>사진 올리기</b>({@code POST /api/study/notes/images}). 공부 한 시간에 스크린샷 수십 장이 정상 —
     * 겨누는 것은 스크립트 폭주와 힙이다. 조회 GET에는 안 건다 — 장을 열면 여러 장이 한꺼번에 오고, 조회의 힙 위험은
     * 횟수가 아니라 동시성이라 이 상한으로는 못 묶는다({@code StudyNoteApiController#image}의 {@code ponytail:}).
     */
    STUDY_NOTE_IMAGE(60, Duration.ofHours(1)),

    /**
     * 여백 글 좋아요. 작성(시간당 10)보다 훨씬 넉넉한 건 <b>정상 사용이 연타</b>여서다 — 목록을 훑으며
     * 마음에 든 문장마다 누르는 것이 이 기능의 쓰임이라, 작성과 같은 한도를 두면 일반 사용이 걸린다.
     */
    STORY_LIKE(60, Duration.ofMinutes(1)),

    /** 맞팔 DM 발송. 사람이 치는 속도로는 분당 60을 못 넘는다 — 스크립트 도배만 걸린다. */
    CHAT_MESSAGE(60, Duration.ofMinutes(1)),

    /** 맞팔 DM 방 <b>새로 만들기</b>(기존 방 열기는 세지 않는다). 맞팔 수가 이미 자연 상한이라 한 겹 더일 뿐이다. */
    CHAT_ROOM_OPEN(10, Duration.ofHours(1)),

    /**
     * 대화 폴링(방 3초·대화함 10초·미읽음 카운트)을 한 키로 센다. 정상 탭 하나는 분당 약 27회라 60이면
     * 탭 둘까지 넉넉하다. 초과분 429는 클라가 조용히 다음 틱으로 넘긴다(설계 §7-4).
     */
    CHAT_POLL(60, Duration.ofMinutes(1)),

    /**
     * 미니앱 토스 로그인·신규가입({@code /api/toss/login·register}). 정상 사용은 앱 진입당 1~2회라
     * 분당 20이면 넉넉하고, 자동화된 인가코드 대량 시도는 걸린다.
     */
    TOSS_AUTH(20, Duration.ofMinutes(1)),

    /**
     * 미니앱 신원 엔드포인트({@code /api/toss/login·register·link})의 <b>클라이언트 IP</b>별 상한.
     *
     * <p>위 {@link #TOSS_AUTH}·{@link #TOSS_LINK}는 토스 {@code userKey}를 키로 쓰는데, 그 키는
     * <b>인가코드를 검증한 뒤에야</b> 나온다 — 즉 인가코드가 쓰레기면 검증이 401로 끝나 그 제한기에
     * 닿지도 못한다. 이 경로는 {@code permitAll}이라, 그대로 두면 미인증 요청 하나하나가 토스로 나가는
     * mTLS 아웃바운드 호출을 <b>무제한</b>으로 유발한다(우리 API 쿼터·요청 스레드 소모). 그래서 검증
     * <b>앞</b>에서 IP로 한 겹 더 센다 — 신원을 몰라도 셀 수 있는 유일한 키다.
     *
     * <p><b>한도를 분당 60으로 넉넉히 잡은 이유</b>: 국내 이동통신은 CGNAT라 다수 사용자가 한 공인 IP를
     * 공유한다. 촘촘하게 잡으면 공격자가 아니라 같은 NAT 뒤의 정상 사용자가 로그인을 못 한다. 목적은
     * 정밀 차단이 아니라 <b>폭주의 상한</b>이고, 고정 윈도우라 1분이면 저절로 풀린다.
     *
     * <p>분산 출처에는 약하다 — {@link RateLimitService} 클래스 주석의 인메모리 한계와 같다.
     */
    TOSS_VERIFY(60, Duration.ofMinutes(1)),

    /**
     * 미니앱 계정 연결 코드 검증({@code /api/toss/link}). <b>브루트포스 방어의 핵심 층</b>이다 —
     * 연결 코드는 사람이 옮겨 적는 8자라 엔트로피가 낮아, 시도 횟수 상한이 없으면 TTL 5분 안에도
     * 의미 있는 추측이 가능해진다. 정상 사용자는 코드 하나를 한두 번 입력할 뿐이다.
     */
    TOSS_LINK(10, Duration.ofHours(1)),

    /**
     * 아이폰 앱 Apple 로그인({@code /api/app/auth/apple})의 <b>클라이언트 IP</b>별 상한 — Apple 토큰을 검증하기 <b>전에</b> 센다.
     * 이유와 한도는 {@link #TOSS_VERIFY}와 같다(permitAll 경로의 아웃바운드 폭주 상한 · CGNAT라 넉넉히).
     */
    APP_AUTH(60, Duration.ofMinutes(1)),

    /**
     * 아이폰 앱 웹 계정 연결 코드 검증. 키는 검증된 Apple sub이고 코드 소비 <b>전에</b> 센다 — {@link #TOSS_LINK}와 같은
     * 8자 코드 브루트포스 방어 층이다.
     */
    APP_LINK(10, Duration.ofHours(1)),

    /**
     * 회원가입({@code POST /signup})의 <b>클라이언트 IP</b>별 상한. 정상 사용자는 평생 1회다.
     *
     * <p>겨누는 것은 계정 양산 자체보다 <b>이 폼이 임의 주소로 메일을 내보내는 문</b>이라는 점이다 —
     * 가입 성공이면 인증 메일이, 이미 있는 이메일이면 「이미 계정 있음」 통지가 그 주소로 나간다. 상한이
     * 없으면 남의 메일함에 우리 도메인 메일을 무제한으로 꽂을 수 있고, 그건 발신 평판(SES)까지 태운다.
     *
     * <p><b>시간당 10으로 넉넉히 잡은 이유</b>: 국내 이동통신은 CGNAT라 한 공인 IP를 다수가 공유한다.
     * 촘촘히 잡으면 공격자가 아니라 같은 NAT 뒤의 정상 신규 사용자가 가입을 못 한다. 목적은 정밀 차단이
     * 아니라 폭주의 상한이고, 고정 윈도우라 한 시간이면 저절로 풀린다.
     */
    SIGNUP(10, Duration.ofHours(1)),

    /**
     * 비밀번호 재설정 요청({@code POST /password/forgot})의 <b>클라이언트 IP</b>별 상한 —
     * 임의 주소로 메일을 내보내는 문이라는 점에서 {@link #SIGNUP}과 같은 성질이고 한도도 같다.
     */
    PASSWORD_FORGOT(10, Duration.ofHours(1)),

    /**
     * 비밀번호 재설정 요청의 <b>정규화한 이메일</b>별 상한 — <b>한 주소로 나가는 발송량 상한</b>이다.
     * IP 키({@link #PASSWORD_FORGOT})만으로는 출처를 분산하면 한 사람의 수신함에 재설정 메일을
     * 무제한으로 꽂을 수 있다. 피해자 수신함과 SES 발신 평판을 지키는 것이 이 키의 실익이다.
     *
     * <p><b>링크 봉쇄는 이 키가 아니라 토큰 쪽에서 끊었다.</b> 예전엔 {@code EmailTokenService.issue}가
     * 직전 미사용 토큰을 죽여서, 공격자가 시간당 3회만 요청해도 피해자가 손에 든 재설정 링크가 계속
     * 무효화됐다. 지금은 발급이 직전 토큰을 건드리지 않고(유효 토큰 복수 허용 + TTL 만료) 무효화는
     * <b>성공 소비 시점</b>에 하므로 그 봉쇄 자체가 없다.
     *
     * <p>⚠️ 남는 것은 <b>쿼터 선점</b>이다 — 공격자가 시간당 3회를 먼저 소진하면 피해자 본인의 요청이
     * 그 시간 동안 {@code ?limited}로 거부된다(재설정은 한 시간 뒤 또는 이미 받은 링크로 가능). 발송량
     * 상한을 얻는 대가이며 <b>수용한 트레이드오프</b>다.
     *
     * <p>키는 {@code trim().toLowerCase(Locale.ROOT)}로 정규화한다 — 안 하면 대소문자·공백만 바꿔 상한을
     * 우회한다. 존재하지 않는 이메일도 <b>똑같이</b> 센다: 상한 반응이 계정 존재 여부에 따라 갈리면 그
     * 자체가 열거 채널이 된다.
     *
     * <p>시간당 3회 — 정상 사용자가 한 시간에 재설정 메일을 세 번 넘게 조를 일은 없다.
     */
    PASSWORD_FORGOT_EMAIL(3, Duration.ofHours(1)),

    /** 인증 메일 재발송({@code POST /verify-email/resend}). 한도와 이유는 {@link #PASSWORD_FORGOT_EMAIL}과 같다. */
    VERIFY_RESEND(3, Duration.ofHours(1));

    private final int limit;
    private final Duration window;

    RateLimitAction(int limit, Duration window) {
        this.limit = limit;
        this.window = window;
    }

    /** 한 윈도우에 허용하는 호출 수. */
    public int limit() {
        return limit;
    }

    /** 카운터가 리셋되는 윈도우 길이. */
    public Duration window() {
        return window;
    }
}
