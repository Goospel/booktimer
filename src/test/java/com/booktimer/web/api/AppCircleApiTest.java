package com.booktimer.web.api;

import com.booktimer.auth.ApiTokenService;
import com.booktimer.blog.BlogModerationService;
import com.booktimer.blog.BlogModerationService.Unit;
import com.booktimer.blog.BlogPost;
import com.booktimer.blog.BlogPostRepository;
import com.booktimer.blog.Moderation.Action;
import com.booktimer.book.Book;
import com.booktimer.book.BookRepository;
import com.booktimer.book.BookStatus;
import com.booktimer.circle.Circle;
import com.booktimer.circle.CircleMemberRepository;
import com.booktimer.circle.CircleRepository;
import com.booktimer.circle.CircleService;
import com.booktimer.circle.CircleService.NewCircle;
import com.booktimer.security.RateLimitService;
import com.booktimer.story.Story;
import com.booktimer.story.StoryRepository;
import com.booktimer.user.AccountService;
import com.booktimer.user.Role;
import com.booktimer.user.User;
import com.booktimer.user.UserRegistrationService;
import com.booktimer.user.UserRepository;
import com.jayway.jsonpath.JsonPath;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 앱 안 모임 S1(설계 2026-12-15-in-app-moim §7.2 · §11 S1) — 모임 글의 읽기 경계(Scope)를 실 H2 + Bearer로 잰다.
 *
 * <p>시험 사용자 여섯: 진행자 H · 실회원 A · 실회원 B · 비회원 N · 샌드박스 회원 S · 빠질 회원 R. 막는 시험마다 같은 픽스처의
 * 열리는 쪽(진행자 글 · 회원 · 공개 글)을 양성 대조로 둔다 — 「다 막는 구현」이 통과하지 못하게.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class AppCircleApiTest {

    private static final ZoneId KST = ZoneId.of("Asia/Seoul");
    private static final String PW = "pw1234qwer!!";
    private static final String NOT_FOUND = "글을 찾을 수 없어요";
    private static final String HIDDEN_POST = "운영 정책으로 가려진 글이에요";

    @Autowired MockMvc mvc;
    @Autowired UserRegistrationService registrationService;
    @Autowired UserRepository userRepository;
    @Autowired ApiTokenService apiTokenService;
    @Autowired CircleService circleService;
    @Autowired CircleRepository circleRepository;
    @Autowired CircleMemberRepository memberRepository;
    @Autowired BlogPostRepository postRepository;
    @Autowired BlogModerationService moderation;
    @Autowired BookRepository bookRepository;
    @Autowired StoryRepository storyRepository;
    @Autowired AccountService accountService;
    @Autowired RateLimitService rateLimitService;
    @Autowired EntityManager em;
    @Autowired Clock clock;

    @BeforeEach
    void clearRateLimits() {
        rateLimitService.clearForTest();
    }

    // ── 세계 ────────────────────────────────────────────────────────────────

    /** 토큰 여섯 + 모임 하나(진행자 H · 실회원 A · B · 샌드박스 S · 아직 회원인 R) — N은 회원 줄이 없다. */
    private record World(long circle, String h, String a, String b, String n, String s, String r) {
    }

    private World world() {
        String h = ready("cxh");
        String a = ready("cxa");
        String b = ready("cxb");
        String n = ready("cxn");
        String s = ready("cxs");
        String r = ready("cxr");
        LocalDate today = today();
        Circle c = circleService.create(new NewCircle("1기", "함께 읽고 쓴다", today, today.plusDays(27), today.plusDays(5), 10,
                "com.goospel.test.moim.c1", user("cxh").getId()));
        circleService.addMember(c.getId(), user("cxa").getId(), false);
        circleService.addMember(c.getId(), user("cxb").getId(), false);
        circleService.addMember(c.getId(), user("cxs").getId(), true);
        circleService.addMember(c.getId(), user("cxr").getId(), false);
        return new World(c.getId(), h, a, b, n, s, r);
    }

    private LocalDate today() {
        return LocalDate.ofInstant(clock.instant(), KST);
    }

    private String ready(String loginId) {
        registrationService.register(loginId + "@booktimer.com", PW, loginId, "닉_" + loginId, "Asia/Seoul", Role.USER, today());
        User u = user(loginId);
        u.confirmBlogIdentity(Instant.now());
        userRepository.saveAndFlush(u);
        return apiTokenService.issue(u);
    }

    private User user(String loginId) {
        return userRepository.findByLoginId(loginId).orElseThrow();
    }

    // ── 도우미 ──────────────────────────────────────────────────────────────

    private ResultActions json(MockHttpServletRequestBuilder request, String token, String body) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions call(MockHttpServletRequestBuilder request, String token) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + token));
    }

    private static String str(String s) {
        return s == null ? "null" : "\"" + s.replace("\"", "\\\"").replace("\n", "\\n") + "\"";
    }

    private static long id(String res) {
        return ((Number) JsonPath.read(res, "$.id")).longValue();
    }

    private ResultActions createCall(String token, String title, String body, Long circle) throws Exception {
        return json(post("/api/app/blog/posts"), token, "{\"draftTitle\":" + str(title) + ",\"draftBody\":" + str(body)
                + ",\"circleId\":" + circle + "}");
    }

    private long create(String token, String title, String body, Long circle) throws Exception {
        return id(createCall(token, title, body, circle).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
    }

    private ResultActions publish(String token, long id, int revision) throws Exception {
        return json(post("/api/app/blog/posts/" + id + "/publish"), token, "{\"revision\":" + revision + "}");
    }

    private long published(String token, String title, String body, Long circle) throws Exception {
        long id = create(token, title, body, circle);
        publish(token, id, 0).andExpect(status().isOk());
        return id;
    }

    private ResultActions view(String token, long id) throws Exception {
        return call(get("/api/app/blog/posts/" + id), token);
    }

    private String viewed(String token, long id) throws Exception {
        return view(token, id).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private List<String> sidsOf(String token, long id) throws Exception {
        return JsonPath.read(viewed(token, id), "$.blocks[*].sentences[*].sid");
    }

    private static String commentsUrl(long postId, String sid) {
        return "/api/app/blog/posts/" + postId + "/sentences/" + sid + "/comments";
    }

    private ResultActions comment(String token, long postId, String sid, String body) throws Exception {
        return json(post(commentsUrl(postId, sid)), token, "{\"body\":" + str(body) + "}");
    }

    private long commented(String token, long postId, String sid, String body) throws Exception {
        return id(comment(token, postId, sid, body).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
    }

    private List<String> sheetBodies(String token, long postId, String sid) throws Exception {
        return JsonPath.read(call(get(commentsUrl(postId, sid)), token).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(), "$[*].body");
    }

    private int countOn(String token, long postId, String sid) throws Exception {
        List<Integer> n = JsonPath.read(viewed(token, postId), "$.blocks[*].sentences[?(@.sid == '" + sid + "')].comments");
        return n.get(0);
    }

    private ResultActions report(String token, String type, long targetId) throws Exception {
        return json(post("/api/app/blog/reports"), token, "{\"targetType\":" + str(type) + ",\"targetId\":" + targetId
                + ",\"reason\":\"SPAM\",\"detail\":null}");
    }

    private ResultActions block(String token, String type, long targetId) throws Exception {
        return json(post("/api/app/blog/blocks"), token, "{\"targetType\":" + str(type) + ",\"targetId\":" + targetId + "}");
    }

    private String room(String token, long circle) throws Exception {
        return call(get("/api/app/circles/" + circle + "/posts"), token).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
    }

    private List<Long> roomIds(String token, long circle) throws Exception {
        List<Number> ids = JsonPath.read(room(token, circle), "$.posts[*].id");
        return ids.stream().map(Number::longValue).toList();
    }

    private List<Long> feedIds(String token) throws Exception {
        List<Number> ids = JsonPath.read(call(get("/api/app/blog/posts"), token).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(), "$.posts[*].id");
        return ids.stream().map(Number::longValue).toList();
    }

    private static List<Long> longs(String json, String path) {
        List<Number> ids = JsonPath.read(json, path);
        return ids.stream().map(Number::longValue).toList();
    }

    private void remove(World w, String loginId) {
        circleService.removeMember(w.circle(), user(loginId).getId());
    }

    // ── REQ-01 · 02 · 03 ────────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-01 · 회원 아닌 사람이 모임 글을 열면 404 — 가린 글이어도 안내 없이 · 회원은 연다")
    void nonMemberGets404EvenWhenHidden() throws Exception {
        World w = world();
        long p = published(w.a(), "모임 글", "모임 안의 문장이다.", w.circle());

        view(w.b(), p).andExpect(status().isOk()); // 양성 대조 — 회원
        view(w.n(), p).andExpect(status().isNotFound()).andExpect(content().string(NOT_FOUND));

        moderation.apply(Unit.POST, p, Action.TEMP, null);

        view(w.b(), p).andExpect(status().isNotFound()).andExpect(content().string(HIDDEN_POST)); // 보이는 회원에겐 가림 안내
        view(w.n(), p).andExpect(status().isNotFound()).andExpect(content().string(NOT_FOUND));  // 비회원에겐 존재 신호 0
    }

    @Test
    @DisplayName("REQ-01 · 회원 아닌 사람의 예전 문장 · 댓글 목록도 404")
    void nonMemberRevsAndSheet404() throws Exception {
        World w = world();
        long p = published(w.a(), "모임 글", "모임 안의 문장이다.", w.circle());
        String sid = sidsOf(w.a(), p).get(0);

        call(get("/api/app/blog/sentences/" + sid + "/revs"), w.b()).andExpect(status().isOk()); // 양성 대조
        call(get(commentsUrl(p, sid)), w.b()).andExpect(status().isOk());
        call(get("/api/app/blog/sentences/" + sid + "/revs"), w.n()).andExpect(status().isNotFound());
        call(get(commentsUrl(p, sid)), w.n()).andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("REQ-01 · 회원 아닌 사람 · 빠진 회원은 진행자 글도 404 — 회원은 연다")
    void nonMemberCannotOpenHostPost() throws Exception {
        World w = world();
        long q = published(w.h(), "1주 질문", "이번 주 질문이다.", w.circle());
        String sid = sidsOf(w.h(), q).get(0);

        view(w.a(), q).andExpect(status().isOk()); // 양성 대조 — 회원
        view(w.r(), q).andExpect(status().isOk());
        view(w.n(), q).andExpect(status().isNotFound()).andExpect(content().string(NOT_FOUND));
        call(get(commentsUrl(q, sid)), w.n()).andExpect(status().isNotFound());

        remove(w, "cxr");
        view(w.r(), q).andExpect(status().isNotFound()).andExpect(content().string(NOT_FOUND));
    }

    @Test
    @DisplayName("REQ-02 · 공개 목록에 모임 글이 없다 — 같은 때 올린 공개 글은 있다")
    void publicFeedHasNoCirclePost() throws Exception {
        World w = world();
        long open = published(w.a(), "공개 글", "누구나 읽는 문장이다.", null);
        long closed = published(w.a(), "모임 글", "회원만 읽는 문장이다.", w.circle());

        for (String token : List.of(w.n(), w.b(), w.a(), w.h())) {
            assertThat(feedIds(token)).contains(open).doesNotContain(closed);
        }
    }

    @Test
    @DisplayName("REQ-03 · 회원 아닌 사람이 모임 글 문장에 댓글을 달면 404 — 회원은 201")
    void nonMemberCannotComment() throws Exception {
        World w = world();
        long p = published(w.a(), "모임 글", "모임 안의 문장이다.", w.circle());
        String sid = sidsOf(w.a(), p).get(0);

        comment(w.n(), p, sid, "비회원 댓글").andExpect(status().isNotFound()).andExpect(content().string(NOT_FOUND));
        comment(w.b(), p, sid, "회원 댓글").andExpect(status().isCreated());
    }

    // ── REQ-04 · 05 · 06 ────────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-04 · 모임 글 문장은 인용 · 걸기 · 쪽지 담기가 주인에게도 404 — 공개 글은 된다")
    void circlePostCannotBeQuotedEvenByOwner() throws Exception {
        World w = world();
        long closed = published(w.a(), "모임 글", "모임 안의 문장이다.", w.circle());
        long open = published(w.a(), "공개 글", "누구나 읽는 문장이다.", null);
        long holder = create(w.a(), "담을 글", "앞 문장이다.", null);
        String cs = sidsOf(w.a(), closed).get(0);
        String os = sidsOf(w.a(), open).get(0);

        String quoteUrl = "/api/app/blog/posts/" + holder + "/quotes";
        json(post(quoteUrl), w.a(), "{\"kind\":\"BLOG\",\"postId\":" + open + ",\"fromSid\":" + str(os) + ",\"toSid\":" + str(os) + "}")
                .andExpect(status().isCreated());
        json(post(quoteUrl), w.a(), "{\"kind\":\"BLOG\",\"postId\":" + closed + ",\"fromSid\":" + str(cs) + ",\"toSid\":" + str(cs) + "}")
                .andExpect(status().isNotFound());

        String openLink = "{\"postId\":" + open + ",\"fromSid\":" + str(os) + ",\"toSid\":" + str(os) + "}";
        String closedLink = "{\"postId\":" + closed + ",\"fromSid\":" + str(cs) + ",\"toSid\":" + str(cs) + "}";
        long note = id(json(post("/api/app/margins"), w.a(), "{\"bookId\":null,\"quote\":null,\"text\":\"생각\",\"link\":" + openLink + "}")
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        json(post("/api/app/margins"), w.a(), "{\"bookId\":null,\"quote\":null,\"text\":\"생각\",\"link\":" + closedLink + "}")
                .andExpect(status().isNotFound());

        json(post("/api/app/margins/" + note + "/quotes"), w.a(), closedLink).andExpect(status().isNotFound());
        json(post("/api/app/margins/" + note + "/quotes"), w.a(), openLink).andExpect(status().is2xxSuccessful());
    }

    @Test
    @DisplayName("REQ-05 · 회원 아닌 사람의 모임 글 · 댓글 신고와 차단은 404 — 회원은 된다")
    void nonMemberCannotReportOrBlock() throws Exception {
        World w = world();
        long p = published(w.a(), "모임 글", "모임 안의 문장이다.", w.circle());
        String sid = sidsOf(w.a(), p).get(0);
        long c = commented(w.h(), p, sid, "진행자 댓글");

        report(w.n(), "POST", p).andExpect(status().isNotFound());
        report(w.n(), "COMMENT", c).andExpect(status().isNotFound());
        block(w.n(), "POST", p).andExpect(status().isNotFound());
        block(w.n(), "COMMENT", c).andExpect(status().isNotFound());

        report(w.b(), "COMMENT", c).andExpect(status().isOk());
        report(w.b(), "POST", p).andExpect(status().isOk());
        block(w.b(), "COMMENT", c).andExpect(status().isOk());
        block(w.b(), "POST", p).andExpect(status().isOk());
    }

    @Test
    @DisplayName("REQ-06 · 회원 아닌 모임으로 초안을 만들면 404 · 저장(PUT)해도 모임이 그대로 · 빠진 회원은 올리기 404")
    void draftNeedsMembership() throws Exception {
        World w = world();
        createCall(w.n(), "비회원", "문장.", w.circle()).andExpect(status().isNotFound());
        createCall(w.a(), "없는 모임", "문장.", 99_999_999L).andExpect(status().isNotFound());

        long mine = create(w.a(), "회원 초안", "문장.", w.circle()); // 양성 대조
        json(put("/api/app/blog/posts/" + mine), w.a(), "{\"draftTitle\":\"고친 제목\",\"draftBody\":\"고친 문장.\",\"revision\":0,\"circleId\":null}")
                .andExpect(status().isOk());
        em.flush();
        em.clear();
        assertThat(postRepository.findById(mine).orElseThrow().getCircleId()).isEqualTo(w.circle());

        long rDraft = create(w.r(), "빠질 회원 초안", "문장.", w.circle());
        remove(w, "cxr");
        publish(w.r(), rDraft, 0).andExpect(status().isNotFound());
        createCall(w.r(), "다시", "문장.", w.circle()).andExpect(status().isNotFound());
        publish(w.a(), mine, 1).andExpect(status().isOk()); // 양성 대조
    }

    // ── REQ-07 방 목록 ──────────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-07 · 방 목록 — 최신순 · 진행자 표시 · 차단 관계와 내 신고 거름 · 200편 상한 · 내 초안은 따로")
    void roomList() throws Exception {
        World w = world();
        long q = published(w.h(), "1주 질문", "이번 주 질문이다.", w.circle());
        long a1 = published(w.a(), "A의 글", "A의 문장이다.", w.circle());
        long b1 = published(w.b(), "B의 글", "B의 문장이다.", w.circle());
        long draft = create(w.a(), "A의 초안", "아직 쓰는 중.", w.circle());
        create(w.a(), "공개 초안", "공개 쪽 초안.", null);

        String full = room(w.a(), w.circle());
        assertThat(longs(full, "$.posts[*].id")).containsExactly(b1, a1, q);
        assertThat(JsonPath.<List<Boolean>>read(full, "$.posts[*].host")).containsExactly(false, false, true);
        assertThat(JsonPath.<List<Boolean>>read(full, "$.posts[*].mine")).containsExactly(false, true, false);
        assertThat(JsonPath.<List<String>>read(full, "$.posts[*].authorName")).containsExactly("닉_cxb", "닉_cxa", "닉_cxh");
        assertThat(longs(full, "$.drafts[*].id")).containsExactly(draft);
        assertThat(JsonPath.<String>read(full, "$.circle.name")).isEqualTo("1기");

        report(w.a(), "POST", b1).andExpect(status().isOk());
        assertThat(roomIds(w.a(), w.circle())).containsExactly(a1, q);       // 내가 신고한 글은 나에게서 빠진다
        assertThat(roomIds(w.b(), w.circle())).containsExactly(b1, a1, q);   // 양성 대조 — 남에겐 그대로
        block(w.b(), "POST", a1).andExpect(status().isOk());
        assertThat(roomIds(w.b(), w.circle())).containsExactly(b1, q);       // 차단 관계(양방향)

        call(get("/api/app/circles/" + w.circle() + "/posts"), w.n()).andExpect(status().isNotFound());
        call(get("/api/app/circles/99999999/posts"), w.a()).andExpect(status().isNotFound());

        User host = user("cxh");
        List<BlogPost> many = new ArrayList<>();
        for (int i = 0; i < 201; i++) {
            BlogPost x = BlogPost.draft(host, "질문 " + i, "문장이다.", w.circle());
            x.publish("질문 " + i, "[]", true, Instant.parse("2026-01-01T00:00:00Z").plusSeconds(i));
            many.add(x);
        }
        postRepository.saveAllAndFlush(many);
        call(get("/api/app/circles/" + w.circle() + "/posts"), w.h()).andExpect(jsonPath("$.posts", hasSize(200)));
    }

    // ── REQ-08 샌드박스 · 빠진 회원 ─────────────────────────────────────────

    @Test
    @DisplayName("REQ-08 · 샌드박스 회원이 실회원 글 id로 보기 · 예전 문장 · 댓글 목록 · 댓글 쓰기 · 신고 · 차단을 부르면 404 — 진행자 글은 200")
    void sandboxCannotReachRealMemberPost() throws Exception {
        World w = world();
        long q = published(w.h(), "1주 질문", "이번 주 질문이다.", w.circle());
        long p = published(w.a(), "A의 글", "A의 문장이다.", w.circle());
        String sid = sidsOf(w.a(), p).get(0);
        long c = commented(w.b(), p, sid, "B의 댓글");

        view(w.s(), q).andExpect(status().isOk()); // 양성 대조 — 진행자 글
        comment(w.s(), q, sidsOf(w.h(), q).get(0), "샌드박스 답").andExpect(status().isCreated());

        view(w.s(), p).andExpect(status().isNotFound()).andExpect(content().string(NOT_FOUND));
        call(get("/api/app/blog/sentences/" + sid + "/revs"), w.s()).andExpect(status().isNotFound());
        call(get(commentsUrl(p, sid)), w.s()).andExpect(status().isNotFound());
        comment(w.s(), p, sid, "샌드박스 댓글").andExpect(status().isNotFound());
        report(w.s(), "POST", p).andExpect(status().isNotFound());
        report(w.s(), "COMMENT", c).andExpect(status().isNotFound());
        block(w.s(), "POST", p).andExpect(status().isNotFound());
        block(w.s(), "COMMENT", c).andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("REQ-05 · 08 · 보이는 진행자 글이어도 안 보이는 사람이 단 댓글은 신고 · 차단 404 — 보이는 회원은 된다")
    void commentReportNeedsVisibleCommenter() throws Exception {
        World w = world();
        long q = published(w.h(), "1주 질문", "이번 주 질문이다.", w.circle());
        long c = commented(w.b(), q, sidsOf(w.h(), q).get(0), "B의 답");

        report(w.s(), "COMMENT", c).andExpect(status().isNotFound());
        block(w.s(), "COMMENT", c).andExpect(status().isNotFound());
        report(w.a(), "COMMENT", c).andExpect(status().isOk()); // 양성 대조 — 실회원
    }

    @Test
    @DisplayName("REQ-08 · 샌드박스 회원의 방 목록엔 진행자 글과 제 글만")
    void sandboxRoomShowsHostAndSelf() throws Exception {
        World w = world();
        long q = published(w.h(), "1주 질문", "이번 주 질문이다.", w.circle());
        published(w.a(), "A의 글", "A의 문장이다.", w.circle());
        long mine = published(w.s(), "S의 글", "S의 문장이다.", w.circle());
        published(w.b(), "B의 글", "B의 문장이다.", w.circle());

        assertThat(roomIds(w.s(), w.circle())).containsExactly(mine, q);
    }

    @Test
    @DisplayName("REQ-08 · 실회원에겐 샌드박스 회원 · 빠진 회원의 글 · 댓글 · 댓글 수가 안 보인다 — 다시 넣으면 다시 보인다")
    void realMemberDoesNotSeeSandboxOrRemoved() throws Exception {
        World w = world();
        long q = published(w.h(), "1주 질문", "이번 주 질문이다.", w.circle());
        String qs = sidsOf(w.h(), q).get(0);
        long sp = published(w.s(), "S의 글", "S의 문장이다.", w.circle());
        long rp = published(w.r(), "R의 글", "R의 문장이다.", w.circle());
        commented(w.s(), q, qs, "샌드박스 답");
        commented(w.r(), q, qs, "R의 답");
        commented(w.b(), q, qs, "B의 답");
        remove(w, "cxr");

        view(w.a(), sp).andExpect(status().isNotFound());
        view(w.a(), rp).andExpect(status().isNotFound());
        view(w.r(), rp).andExpect(status().isOk()); // 주인은 늘 자기 글
        assertThat(roomIds(w.a(), w.circle())).containsExactly(q);
        assertThat(sheetBodies(w.a(), q, qs)).containsExactly("B의 답");
        assertThat(countOn(w.a(), q, qs)).isEqualTo(1);
        assertThat(sheetBodies(w.h(), q, qs)).containsExactly("샌드박스 답", "R의 답", "B의 답"); // 양성 대조 — 진행자는 전부
        assertThat(countOn(w.h(), q, qs)).isEqualTo(3);

        circleService.addMember(w.circle(), user("cxr").getId(), false);

        view(w.a(), rp).andExpect(status().isOk());
        assertThat(roomIds(w.a(), w.circle())).containsExactly(rp, q);
        assertThat(sheetBodies(w.a(), q, qs)).containsExactly("R의 답", "B의 답");
        assertThat(countOn(w.a(), q, qs)).isEqualTo(2);
    }

    @Test
    @DisplayName("REQ-08 · 방 목록과 글 보기는 같은 판정 — 진행자 · 실회원 · 샌드박스 회원마다 목록의 글 id 집합 = 올린 모임 글 가운데 글 보기가 200인 id 집합")
    void roomListAgreesWithView() throws Exception {
        World w = world();
        List<Long> all = new ArrayList<>();
        all.add(published(w.h(), "질문", "질문 문장이다.", w.circle()));
        all.add(published(w.a(), "A", "A 문장이다.", w.circle()));
        long bp = published(w.b(), "B", "B 문장이다.", w.circle());
        all.add(bp);
        all.add(published(w.s(), "S", "S 문장이다.", w.circle()));
        all.add(published(w.r(), "R", "R 문장이다.", w.circle()));
        long hidden = published(w.b(), "가린 글", "가릴 문장이다.", w.circle()); // 주인에겐 열려도 목록엔 없다 — 비교 밖에서 따로 단언
        moderation.apply(Unit.POST, hidden, Action.TEMP, null);
        remove(w, "cxr");
        block(w.a(), "POST", bp).andExpect(status().isOk());

        for (String token : List.of(w.h(), w.a(), w.b(), w.s())) {
            Set<Long> viewable = new HashSet<>();
            for (long id : all) {
                if (view(token, id).andReturn().getResponse().getStatus() == 200) viewable.add(id);
            }
            List<Long> listed = roomIds(token, w.circle());
            assertThat(new HashSet<>(listed)).isEqualTo(viewable);
            assertThat(listed).doesNotContain(hidden);
        }
    }

    // ── REQ-09 모임 목록 ────────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-09 · 모임 목록 — 모집 중(남은 자리 · 상품 · 기간) · 내 모임 · 기한 지난 모임은 모집에 없다")
    void circleCards() throws Exception {
        World w = world();
        LocalDate today = today();
        long hostId = user("cxh").getId();
        Circle late = circleService.create(new NewCircle("0기", "지난 모집", today.minusDays(30), today.minusDays(3), today.minusDays(1),
                10, "com.goospel.test.moim.c0", hostId));
        Circle free = circleService.create(new NewCircle("무료", "상품 없는 모임", today, null, today.plusDays(3), null, null, hostId));

        String n = call(get("/api/app/circles"), w.n()).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(longs(n, "$.open[*].id")).containsExactly(w.circle());
        assertThat(JsonPath.<List<Object>>read(n, "$.mine")).isEmpty();
        assertThat(JsonPath.<Integer>read(n, "$.open[0].seatsLeft")).isEqualTo(7); // 10 − 실회원 A · B · R(샌드박스 · 진행자 빼고)
        assertThat(JsonPath.<String>read(n, "$.open[0].productId")).isEqualTo("com.goospel.test.moim.c1");
        assertThat(JsonPath.<String>read(n, "$.open[0].startsOn")).isEqualTo(today.toString());
        assertThat(JsonPath.<String>read(n, "$.open[0].endsOn")).isEqualTo(today.plusDays(27).toString());
        assertThat(JsonPath.<String>read(n, "$.open[0].joinUntil")).isEqualTo(today.plusDays(5).toString());
        assertThat(JsonPath.<Boolean>read(n, "$.open[0].member")).isFalse();

        String a = call(get("/api/app/circles"), w.a()).andReturn().getResponse().getContentAsString();
        assertThat(JsonPath.<List<Object>>read(a, "$.open")).isEmpty();
        assertThat(longs(a, "$.mine[*].id")).containsExactly(w.circle());
        assertThat(JsonPath.<Boolean>read(a, "$.mine[0].member")).isTrue();
        assertThat(JsonPath.<Boolean>read(a, "$.mine[0].host")).isFalse();

        String h = call(get("/api/app/circles"), w.h()).andReturn().getResponse().getContentAsString();
        assertThat(longs(h, "$.mine[*].id")).containsExactlyInAnyOrder(w.circle(), late.getId(), free.getId());
        assertThat(JsonPath.<List<Boolean>>read(h, "$.mine[*].host")).containsOnly(true);
    }

    // ── REQ-11 탈퇴 ─────────────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-11 · 모임 글 · 댓글 · 회원 줄이 있는 계정을 탈퇴시켜도 FK 위반이 없다 — 진행자 모임은 진행자 없이 남는다")
    void purgeWithCircleRows() throws Exception {
        World w = world();
        long q = published(w.h(), "질문", "질문 문장이다.", w.circle());
        long p = published(w.a(), "A", "A 문장이다.", w.circle());
        commented(w.a(), q, sidsOf(w.h(), q).get(0), "A의 답");
        commented(w.b(), p, sidsOf(w.a(), p).get(0), "B의 답");
        long aId = user("cxa").getId();
        long hId = user("cxh").getId();

        accountService.deleteAccount("cxa@booktimer.com", PW);
        em.flush();
        accountService.deleteAccount("cxh@booktimer.com", PW);
        em.flush();
        em.clear();

        Circle c = circleRepository.findById(w.circle()).orElseThrow();
        assertThat(c.getHostId()).isNull();
        assertThat(memberRepository.findByCircleIdAndUserId(w.circle(), aId)).isEmpty();
        assertThat(memberRepository.findByCircleIdAndUserId(w.circle(), hId)).isEmpty();
        assertThat(memberRepository.findByCircleIdAndUserId(w.circle(), user("cxb").getId())).isPresent(); // 양성 대조
    }

    // ── REQ-22 쪽지 담기 ────────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-22 · 모임 글 초안에도 내 쪽지 MARGIN · BOOK 상자를 넣을 수 있고 회원에겐 글만 보인다")
    void noteBoxesIntoCircleDraft() throws Exception {
        World w = world();
        Book book = bookRepository.saveAndFlush(Book.register(user("cxa"), "데미안", "헤르만 헤세", null, null, null, null, BookStatus.READING));
        Story note = storyRepository.saveAndFlush(Story.of(user("cxa"), "내 생각이다.", book, null, "새는 알에서 나오려고 투쟁한다"));
        long p = create(w.a(), "모임 글", "앞 문장이다.", w.circle());
        String url = "/api/app/blog/posts/" + p + "/quotes";
        json(post(url), w.a(), "{\"kind\":\"BOOK\",\"storyId\":" + note.getId() + "}").andExpect(status().isCreated());
        json(post(url), w.a(), "{\"kind\":\"MARGIN\",\"storyId\":" + note.getId() + ",\"revision\":0,\"from\":0,\"to\":0}")
                .andExpect(status().isCreated());
        int rev = JsonPath.read(viewed(w.a(), p), "$.draft.revision");
        json(put("/api/app/blog/posts/" + p), w.a(), "{\"draftTitle\":\"모임 글\",\"draftBody\":\"앞 문장이다.\\n⟦인용 1⟧\\n⟦인용 2⟧\",\"revision\":"
                + rev + "}").andExpect(status().isOk());
        publish(w.a(), p, rev + 1).andExpect(status().isOk());

        String b = viewed(w.b(), p);
        assertThat(JsonPath.<List<String>>read(b, "$.blocks[?(@.type == 'Q')].quote.kind")).containsExactly("BOOK", "MARGIN");
        assertThat(JsonPath.<List<String>>read(b, "$.blocks[?(@.type == 'Q')].quote.text")).contains("내 생각이다.");
        assertThat(JsonPath.<List<Object>>read(b, "$.blocks[?(@.type == 'Q')].quote.sourceNote")).containsOnlyNulls();
        String a = viewed(w.a(), p);
        assertThat(JsonPath.<List<Object>>read(a, "$.blocks[?(@.type == 'Q')].quote.sourceNote")).doesNotContainNull(); // 양성 대조 — 주인
    }

    // ── REQ-28 진행자 · 차단 ────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-28 · 진행자는 차단과 관계없이 모임의 모든 글 · 댓글을 보고 댓글을 단다 — 차단한 회원 · 차단당한 회원 모두")
    void hostIgnoresBlocks() throws Exception {
        World w = world();
        long q = published(w.h(), "질문", "질문 문장이다.", w.circle());
        long ap = published(w.a(), "A", "A 문장이다.", w.circle());
        long bp = published(w.b(), "B", "B 문장이다.", w.circle());
        String as = sidsOf(w.a(), ap).get(0);
        commented(w.a(), ap, as, "A의 자기 글 댓글");
        block(w.h(), "POST", ap).andExpect(status().isOk()); // 진행자가 A를 차단
        block(w.b(), "POST", q).andExpect(status().isOk());  // B가 진행자를 차단

        view(w.h(), ap).andExpect(status().isOk());
        view(w.h(), bp).andExpect(status().isOk());
        assertThat(roomIds(w.h(), w.circle())).containsExactly(bp, ap, q);
        assertThat(sheetBodies(w.h(), ap, as)).containsExactly("A의 자기 글 댓글");
        comment(w.h(), ap, as, "진행자 댓글").andExpect(status().isCreated());
        comment(w.h(), bp, sidsOf(w.b(), bp).get(0), "진행자 댓글").andExpect(status().isCreated());
    }

    @Test
    @DisplayName("REQ-28 · 회원이 진행자를 차단하면 그 회원에겐 진행자 글이 방 목록 · 글 보기 · 댓글 목록에서 빠지고 진행자 글에 댓글은 403 — 차단 없는 회원(양성 대조)은 그대로 보고 단다 · 같은 차단은 공개 글에서도 그대로 막는다")
    void memberBlockingHost() throws Exception {
        World w = world();
        long q = published(w.h(), "질문", "질문 문장이다.", w.circle());
        long open = published(w.h(), "진행자 공개 글", "공개 문장이다.", null);
        String qs = sidsOf(w.h(), q).get(0);
        long ap = published(w.a(), "A", "A 문장이다.", w.circle());
        String as = sidsOf(w.a(), ap).get(0);
        commented(w.h(), ap, as, "진행자 댓글");
        commented(w.b(), ap, as, "B 댓글");

        block(w.b(), "POST", q).andExpect(status().isOk());

        assertThat(roomIds(w.b(), w.circle())).containsExactly(ap);
        view(w.b(), q).andExpect(status().isNotFound());
        call(get(commentsUrl(q, qs)), w.b()).andExpect(status().isNotFound());
        assertThat(sheetBodies(w.b(), ap, as)).containsExactly("B 댓글");
        comment(w.b(), q, qs, "B의 답").andExpect(status().isForbidden());
        view(w.b(), open).andExpect(status().isNotFound());

        assertThat(roomIds(w.a(), w.circle())).containsExactly(ap, q); // 양성 대조
        view(w.a(), q).andExpect(status().isOk());
        assertThat(sheetBodies(w.a(), ap, as)).containsExactly("진행자 댓글", "B 댓글");
        comment(w.a(), q, qs, "A의 답").andExpect(status().isCreated());
        view(w.a(), open).andExpect(status().isOk());
    }

    // ── REQ-29 새 댓글 수 ───────────────────────────────────────────────────

    @Test
    @DisplayName("REQ-29 · 방의 내 글 줄 새 댓글 수 — 확인 뒤 보이는 사람이 단 것만 · 확인하면 0")
    void newCommentsInRoom() throws Exception {
        World w = world();
        long ap = published(w.a(), "A", "A 문장이다.", w.circle());
        long bp = published(w.b(), "B", "B 문장이다.", w.circle());
        String as = sidsOf(w.a(), ap).get(0);
        commented(w.r(), ap, as, "R 댓글");
        commented(w.b(), ap, as, "B 댓글");
        commented(w.h(), ap, as, "진행자 댓글");
        commented(w.a(), ap, as, "내 댓글");
        commented(w.a(), bp, sidsOf(w.b(), bp).get(0), "A가 B 글에");
        remove(w, "cxr");

        String r = room(w.a(), w.circle());
        assertThat(JsonPath.<List<Integer>>read(r, "$.posts[?(@.id == " + ap + ")].newComments")).containsExactly(2);
        assertThat(JsonPath.<List<Integer>>read(r, "$.posts[?(@.id == " + bp + ")].newComments")).containsExactly(0);
        assertThat(JsonPath.<List<Integer>>read(room(w.b(), w.circle()), "$.posts[?(@.id == " + bp + ")].newComments"))
                .containsExactly(1); // 양성 대조 — B 쪽 자기 글

        call(post("/api/app/blog/posts/" + ap + "/seen"), w.a()).andExpect(status().is2xxSuccessful());
        assertThat(JsonPath.<List<Integer>>read(room(w.a(), w.circle()), "$.posts[?(@.id == " + ap + ")].newComments"))
                .containsExactly(0);
    }
}
