package com.booktimer.web.api;

import com.booktimer.auth.ApiTokenService;
import com.booktimer.book.Book;
import com.booktimer.book.BookRepository;
import com.booktimer.book.BookStatus;
import com.booktimer.security.RateLimitService;
import com.booktimer.story.Story;
import com.booktimer.story.StoryRepository;
import com.booktimer.user.Role;
import com.booktimer.user.User;
import com.booktimer.user.UserRegistrationService;
import com.booktimer.user.UserRepository;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 책생글 M1 — 앱 여백(쪽지) API {@code /api/app/margins/**}(설계 §5.1 · REQ-210 · 211 · 218 · 219 · 227) — 실 H2 + Bearer.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class AppMarginApiControllerTest {

    private static final String SEOUL = "Asia/Seoul";

    @Autowired MockMvc mvc;
    @Autowired UserRegistrationService registrationService;
    @Autowired UserRepository userRepository;
    @Autowired ApiTokenService apiTokenService;
    @Autowired BookRepository bookRepository;
    @Autowired StoryRepository storyRepository;
    @Autowired RateLimitService rateLimitService;
    @Autowired Clock clock;
    @Autowired JdbcTemplate jdbcTemplate;
    @PersistenceContext EntityManager entityManager;

    @BeforeEach
    void clearRateLimits() {
        rateLimitService.clearForTest();
    }

    private User register(String loginId) {
        registrationService.register(loginId + "@booktimer.com", "pw1234qwer!!", loginId, "닉_" + loginId, SEOUL, Role.USER,
                LocalDate.ofInstant(clock.instant(), ZoneId.of(SEOUL)));
        return userRepository.findByLoginId(loginId).orElseThrow();
    }

    private Book book(User owner) {
        return bookRepository.saveAndFlush(Book.register(owner, "데미안", "헤르만 헤세", null, null, null, null, BookStatus.READING));
    }

    private ResultActions json(MockHttpServletRequestBuilder request, String token, String body) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions call(MockHttpServletRequestBuilder request, String token) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + token));
    }

    private static String note(Long bookId, String quote, String text) {
        return "{\"bookId\":" + bookId + ",\"quote\":" + str(quote) + ",\"text\":" + str(text) + "}";
    }

    private static String edit(String quote, String text, int revision, Boolean exported) {
        return "{\"quote\":" + str(quote) + ",\"text\":" + str(text) + ",\"revision\":" + revision
                + ",\"exported\":" + exported + "}";
    }

    private static String str(String s) {
        return s == null ? "null" : "\"" + s + "\"";
    }

    private Long create(String token, String body) throws Exception {
        String res = json(post("/api/app/margins"), token, body).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return Long.parseLong(res.replaceAll("(?s)^\\{\"id\":(\\d+),.*", "$1"));
    }

    @Test
    @DisplayName("REQ-210 · 생각 10,200자 저장 · 10,201자 400 · 둘 다 비면 400 · bookId 없이 200")
    void lengthAndPresenceRules() throws Exception {
        User me = register("mlen");
        String token = apiTokenService.issue(me);
        Long bookId = book(me).getId();

        Long id = create(token, note(bookId, null, "가".repeat(10_200)));
        assertThat(storyRepository.findById(id).orElseThrow().getText()).hasSize(10_200);
        json(post("/api/app/margins"), token, note(bookId, null, "가".repeat(10_201)))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_PLAIN));
        json(post("/api/app/margins"), token, note(bookId, " ", "  ")).andExpect(status().isBadRequest());
        Long bookless = create(token, note(null, null, "책 없이 끄적인 생각"));
        assertThat(storyRepository.findById(bookless).orElseThrow().getBook()).isNull();
    }

    @Test
    @DisplayName("REQ-210 · bookId 없이 quote를 보내면 400 — 출처 없는 책 문장이 생기지 않는다(J84)")
    void booklessQuoteIs400() throws Exception {
        User me = register("mbq");
        String token = apiTokenService.issue(me);
        long before = storyRepository.count();

        json(post("/api/app/margins"), token, note(null, "새는 알에서 나오려고 투쟁한다", "생각"))
                .andExpect(status().isBadRequest());
        assertThat(storyRepository.count()).isEqualTo(before);
        // 양성 대조 — 책이 있으면 같은 몸이 된다 · 출처 스냅샷이 붙는다
        Long id = create(token, note(book(me).getId(), "새는 알에서 나오려고 투쟁한다", "생각"));
        assertThat(storyRepository.findById(id).orElseThrow().getQuoteSource()).isEqualTo("『데미안』 · 헤르만 헤세");
    }

    @Test
    @DisplayName("REQ-210 · AI 기록만 있는 옮긴 쪽지는 빈 글로 저장 200(양성 대조: AI 기록 없는 쪽지는 400)")
    void aiOnlyNoteMayBeEmptied() throws Exception {
        User me = register("mai");
        String token = apiTokenService.issue(me);
        Long withAi = create(token, note(null, null, "옮겨 온 글"));
        Story s = storyRepository.findById(withAi).orElseThrow();
        s.recordRound("{\"rounds\":[]}", 10, Instant.parse("2026-11-23T00:00:00Z"));
        storyRepository.saveAndFlush(s);
        Long plain = create(token, note(null, null, "AI 기록 없는 쪽지"));

        json(put("/api/app/margins/" + withAi), token, edit(null, "", 0, null)).andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value(""))
                .andExpect(jsonPath("$.revision").value(1));
        json(put("/api/app/margins/" + plain), token, edit(null, "", 0, null)).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("REQ-211 · 낡은 판으로 고치면 409, 생각 그대로")
    void staleRevisionIs409() throws Exception {
        User me = register("mstale");
        String token = apiTokenService.issue(me);
        Long id = create(token, note(null, null, "처음"));
        json(put("/api/app/margins/" + id), token, edit(null, "두 번째", 0, null)).andExpect(status().isOk())
                .andExpect(jsonPath("$.revision").value(1));

        json(put("/api/app/margins/" + id), token, edit(null, "낡은 판의 덮어쓰기", 0, null))
                .andExpect(status().isConflict())
                .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_PLAIN));
        Story after = storyRepository.findById(id).orElseThrow();
        assertThat(after.getText()).isEqualTo("두 번째");
        assertThat(after.getRevision()).isEqualTo(1);
    }

    @Test
    @DisplayName("REQ-218 · 쪽지 만들기 31번째 429(30번째까지 201)")
    void thirtyFirstCreateIs429() throws Exception {
        User me = register("mrate");
        String token = apiTokenService.issue(me);
        for (int i = 1; i <= 30; i++) {
            json(post("/api/app/margins"), token, note(null, null, "쪽지 " + i)).andExpect(status().isCreated());
        }
        json(post("/api/app/margins"), token, note(null, null, "쪽지 31")).andExpect(status().isTooManyRequests());
    }

    @Test
    @DisplayName("REQ-219 · 책 없는 쪽지가 ?book=none에 — 책 있는 쪽지 · 남의 책 없는 쪽지는 없다")
    void booklessListing() throws Exception {
        User me = register("mnone");
        User other = register("mnoneother");
        String token = apiTokenService.issue(me);
        Long bookless = create(token, note(null, null, "책 없는 쪽지"));
        create(token, note(book(me).getId(), null, "책 있는 쪽지"));
        create(apiTokenService.issue(other), note(null, null, "남의 책 없는 쪽지"));

        call(get("/api/app/margins").param("book", "none"), token).andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].id").value(bookless));
    }

    @Test
    @DisplayName("M1 · 목록 미리보기 80자 자르기가 이모지(서로게이트 쌍)를 반으로 가르지 않는다")
    void previewDoesNotSplitSurrogatePair() throws Exception {
        String token = apiTokenService.issue(register("mprev"));
        create(token, note(null, null, "가".repeat(79) + "😀" + "나"));

        call(get("/api/app/margins").param("book", "none"), token).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].preview").value("가".repeat(79)));
    }

    @Test
    @DisplayName("F1 확인 질문 3 · 목록 미리보기는 생각의 공백 · 줄바꿈 덩어리를 공백 하나로 접은 앞 80자(옮긴 글의 옛 제목 + 빈 줄 + 본문)")
    void previewCollapsesLineBreaks() throws Exception {
        String token = apiTokenService.issue(register("mfold"));
        create(token, note(null, null, "  익숙한 길에서 벗어나기\\n\\n퇴근길을 바꿔 본 건\\t 지난주였다  "));
        create(token, note(null, null, "가\\n".repeat(50)));

        call(get("/api/app/margins").param("book", "none"), token).andExpect(status().isOk())
                .andExpect(jsonPath("$[1].preview").value("익숙한 길에서 벗어나기 퇴근길을 바꿔 본 건 지난주였다"))
                .andExpect(jsonPath("$[0].preview").value("가 ".repeat(40))); // 접은 뒤에 80자를 자른다
    }

    @Test
    @DisplayName("F1 확인 질문 3 · 목록 한 줄에 quoteSource — 옮긴 문장이 없는 쪽지는 null")
    void summaryCarriesQuoteSource() throws Exception {
        User me = register("msrc");
        String token = apiTokenService.issue(me);
        Long bookId = book(me).getId();
        create(token, note(bookId, "새는 알에서 나오려고 투쟁한다", null));
        create(apiTokenService.issue(me), note(null, null, "책 없는 생각"));

        call(get("/api/app/books/" + bookId + "/margins"), token).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].quoteSource").value("『데미안』 · 헤르만 헤세"));
        call(get("/api/app/margins").param("book", "none"), token).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].quoteSource").doesNotExist());
    }

    @Test
    @DisplayName("REQ-219 · 남의 쪽지는 조회 · 고치기 · 지우기 모두 404(AI는 동의 문턱이 먼저 — WritingApiControllerAiTest status404)")
    void othersNoteIs404() throws Exception {
        User owner = register("mowner");
        String ownerToken = apiTokenService.issue(owner);
        String thief = apiTokenService.issue(register("mthief"));
        Long id = create(ownerToken, note(book(owner).getId(), null, "주인의 생각"));

        call(get("/api/app/margins/" + id), thief).andExpect(status().isNotFound());
        json(put("/api/app/margins/" + id), thief, edit(null, "덮어쓰기", 0, null)).andExpect(status().isNotFound());
        call(delete("/api/app/margins/" + id), thief).andExpect(status().isNotFound());
        assertThat(storyRepository.findById(id).orElseThrow().getText()).isEqualTo("주인의 생각");
        // 책 없는 쪽지도 같은 판정 — 책을 거쳐 주인을 고르지 않는다(옛 좋아요 경로 포함)
        Long bookless = create(ownerToken, note(null, null, "주인의 책 없는 쪽지"));
        call(get("/api/app/margins/" + bookless), thief).andExpect(status().isNotFound());
        json(put("/api/app/margins/" + bookless), thief, edit(null, "덮어쓰기", 0, null)).andExpect(status().isNotFound());
        call(delete("/api/app/margins/" + bookless), thief).andExpect(status().isNotFound());
        mvc.perform(post("/api/stories/" + bookless + "/like").with(user("mthief@booktimer.com")).with(csrf()))
                .andExpect(status().isNotFound());
        assertThat(storyRepository.findById(bookless).orElseThrow().getText()).isEqualTo("주인의 책 없는 쪽지");
        mvc.perform(post("/api/stories/" + bookless + "/like").with(user("mowner@booktimer.com")).with(csrf()))
                .andExpect(status().isOk()); // 양성 대조 — 주인은 누를 수 있다
        // 양성 대조 — 주인은 읽고 지울 수 있다
        call(get("/api/app/margins/" + id), ownerToken).andExpect(status().isOk()).andExpect(jsonPath("$.text").value("주인의 생각"));
        call(delete("/api/app/margins/" + id), ownerToken).andExpect(status().isNoContent());
        assertThat(storyRepository.findById(id)).isEmpty();
    }

    @Test
    @DisplayName("REQ-227 · exported:true면 exported_at — 빠지면 그대로 null")
    void exportedMarksOnce() throws Exception {
        User me = register("mexp");
        String token = apiTokenService.issue(me);
        Long id = create(token, note(null, null, "내보낼 생각"));

        json(put("/api/app/margins/" + id), token, edit(null, "내보낼 생각", 0, null)).andExpect(status().isOk())
                .andExpect(jsonPath("$.exported").value(false));
        assertThat(storyRepository.findById(id).orElseThrow().getExportedAt()).isNull();
        json(put("/api/app/margins/" + id), token, edit(null, "내보낼 생각", 1, true)).andExpect(status().isOk())
                .andExpect(jsonPath("$.exported").value(true));
        assertThat(storyRepository.findById(id).orElseThrow().getExportedAt()).isNotNull();
    }

    // ── 여백 채팅 — 차례 저장(설계 2026-12-13-margin-owl-chat PR-1 · REQ-700 ~ 705 · 709) ──────────────────

    private static final JsonMapper JSON = JsonMapper.builder().build();

    private static Map<String, Object> turn(String text, Integer round, Integer question) {
        Map<String, Object> t = new LinkedHashMap<>();
        t.put("text", text);
        t.put("round", round);
        t.put("question", question);
        return t;
    }

    private static String turnsEdit(String text, int revision, String unsent, List<Map<String, Object>> turns) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("quote", null);
        b.put("text", text);
        b.put("revision", revision);
        b.put("turns", turns);
        b.put("unsent", unsent);
        return JSON.writeValueAsString(b);
    }

    @Test
    @DisplayName("REQ-700 · PUT 차례 · 보내지 않은 글이 응답과 다시 읽기에 그대로 온다(몸의 text는 무시하고 이은 글 — REQ-701)")
    void putTurnsRoundTrips() throws Exception {
        String token = apiTokenService.issue(register("mturn"));
        Long id = create(token, note(null, null, "처음"));

        json(put("/api/app/margins/" + id), token, turnsEdit("무시될 글", 0, " 지금 이걸 ",
                List.of(turn("출근길에 늘 큰길로만", null, null), turn("", null, null))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value("출근길에 늘 큰길로만\n\n지금 이걸"))
                .andExpect(jsonPath("$.turns", hasSize(2)))
                .andExpect(jsonPath("$.turns[0].text").value("출근길에 늘 큰길로만"))
                .andExpect(jsonPath("$.turns[1].text").value(""))
                .andExpect(jsonPath("$.unsent").value("지금 이걸"));

        call(get("/api/app/margins/" + id), token).andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value("출근길에 늘 큰길로만\n\n지금 이걸"))
                .andExpect(jsonPath("$.turns", hasSize(2)))
                .andExpect(jsonPath("$.turns[0].round").doesNotExist())
                .andExpect(jsonPath("$.unsent").value("지금 이걸"))
                .andExpect(jsonPath("$.revision").value(1));
    }

    @Test
    @DisplayName("REQ-700 · turns 없이 unsent만 온 PUT은 unsent를 무시하고 몸의 글을 저장한다(옛 앱 보호)")
    void putUnsentWithoutTurnsKeepsBodyText() throws Exception {
        String token = apiTokenService.issue(register("munsent"));
        Long id = create(token, note(null, null, "처음"));
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("quote", null);
        b.put("text", "긴 글 그대로");
        b.put("revision", 0);
        b.put("unsent", "x");

        json(put("/api/app/margins/" + id), token, JSON.writeValueAsString(b))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value("긴 글 그대로"))
                .andExpect(jsonPath("$.turns", hasSize(1)))
                .andExpect(jsonPath("$.turns[0].text").value("긴 글 그대로"))
                .andExpect(jsonPath("$.unsent").value(""));
    }

    @Test
    @DisplayName("REQ-700 · POST로 차례가 든 새 쪽지를 만든다(라운드가 없으니 참조는 지워진다)")
    void postWithTurns() throws Exception {
        String token = apiTokenService.issue(register("mturnpost"));
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("bookId", null);
        b.put("text", "무시될 글");
        b.put("turns", List.of(turn("오프라인에서 보낸 처음 생각", null, null), turn("오프라인 답", 0, 1)));
        b.put("unsent", "남은 글");

        Long id = create(token, JSON.writeValueAsString(b));

        call(get("/api/app/margins/" + id), token).andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value("오프라인에서 보낸 처음 생각\n\n오프라인 답\n\n남은 글"))
                .andExpect(jsonPath("$.turns", hasSize(2)))
                .andExpect(jsonPath("$.turns[1].text").value("오프라인 답"))
                .andExpect(jsonPath("$.turns[1].round").doesNotExist())
                .andExpect(jsonPath("$.unsent").value("남은 글"));
    }

    @Test
    @DisplayName("REQ-702 · 이은 글이 10,201자면 400(10,200자는 된다)")
    void joinedTextCap() throws Exception {
        String token = apiTokenService.issue(register("mturncap"));
        Long id = create(token, note(null, null, "처음"));

        json(put("/api/app/margins/" + id), token, turnsEdit(null, 0, "",
                List.of(turn("가".repeat(5_100), null, null), turn("나".repeat(5_099), null, null))))
                .andExpect(status().isBadRequest())
                .andExpect(content().string("생각은 10,200자까지 쓸 수 있어요"));
        json(put("/api/app/margins/" + id), token, turnsEdit(null, 0, "",
                List.of(turn("가".repeat(5_100), null, null), turn("나".repeat(5_098), null, null))))
                .andExpect(status().isOk());
        assertThat(storyRepository.findById(id).orElseThrow().getText()).hasSize(10_200);
    }

    @Test
    @DisplayName("REQ-703 · 없는 질문을 가리키는 참조는 지우고 글은 남긴다(그 쪽지 ai_log 기준)")
    void invalidRefsDropped() throws Exception {
        String token = apiTokenService.issue(register("mturnref"));
        Long id = create(token, note(null, null, "처음"));
        Story s = storyRepository.findById(id).orElseThrow();
        s.recordRound("{\"rounds\":[{\"step\":\"ASK\",\"at\":\"2026-11-23T00:00:00Z\",\"focus\":null,\"bodyChars\":2,"
                + "\"questions\":[{\"text\":\"무엇이 떠올랐나요?\",\"anchor\":null},{\"text\":\"누가 있었나요?\",\"anchor\":null}]}]}",
                10, Instant.parse("2026-11-23T00:00:00Z"));
        storyRepository.saveAndFlush(s);

        json(put("/api/app/margins/" + id), token, turnsEdit(null, 0, "", List.of(turn("맞는 참조", 0, 1),
                turn("질문 번호 밖", 0, 2), turn("라운드 밖", 1, 0), turn("한쪽만", 0, null))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.turns[0].round").value(0))
                .andExpect(jsonPath("$.turns[0].question").value(1))
                .andExpect(jsonPath("$.turns[1].round").doesNotExist())
                .andExpect(jsonPath("$.turns[1].text").value("질문 번호 밖"))
                .andExpect(jsonPath("$.turns[2].round").doesNotExist())
                .andExpect(jsonPath("$.turns[3].round").doesNotExist())
                .andExpect(jsonPath("$.text").value("맞는 참조\n\n질문 번호 밖\n\n라운드 밖\n\n한쪽만"));
    }

    @Test
    @DisplayName("REQ-705 · 옛 쪽지 GET은 차례 하나 · 빈 글은 0개 · 행은 그대로")
    void legacyNoteGet() throws Exception {
        User me = register("mturnold");
        String token = apiTokenService.issue(me);
        Long id = create(token, note(null, null, "옛 쪽지의 글\\n\\n둘째 문단")); // JSON 이스케이프 — 실제 글은 빈 줄 하나
        Long quoteOnly = create(token, note(book(me).getId(), "옮긴 문장만", null));

        call(get("/api/app/margins/" + id), token).andExpect(status().isOk())
                .andExpect(jsonPath("$.turns", hasSize(1)))
                .andExpect(jsonPath("$.turns[0].text").value("옛 쪽지의 글\n\n둘째 문단"))
                .andExpect(jsonPath("$.unsent").value(""));
        call(get("/api/app/margins/" + quoteOnly), token).andExpect(status().isOk())
                .andExpect(jsonPath("$.turns", hasSize(0)));
        entityManager.flush();
        assertThat(jdbcTemplate.queryForObject("SELECT turns_json FROM story WHERE id = ?", String.class, id))
                .as("읽기는 DB에 쓰지 않는다").isNull();
    }

    @Test
    @DisplayName("REQ-705 · 차례 문서가 글과 어긋나면 옛 쪽지처럼 본다(되돌리기 안전)")
    void mismatchedTurnsFallBack() throws Exception {
        String token = apiTokenService.issue(register("mturnrb"));
        Long id = create(token, note(null, null, "처음"));
        json(put("/api/app/margins/" + id), token, turnsEdit(null, 0, "", List.of(turn("처음 생각", null, null), turn("답", null, null))))
                .andExpect(status().isOk());
        entityManager.flush();
        jdbcTemplate.update("UPDATE story SET text = ? WHERE id = ?", "되돌린 서버가 고친 글", id); // 옛 서버는 turns_json을 모른다
        entityManager.clear();

        call(get("/api/app/margins/" + id), token).andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value("되돌린 서버가 고친 글"))
                .andExpect(jsonPath("$.turns", hasSize(1)))
                .andExpect(jsonPath("$.turns[0].text").value("되돌린 서버가 고친 글"));
    }

    @Test
    @DisplayName("REQ-705 · 깨진 turns_json은 옛 쪽지로 물러나고 500이 아니다")
    void brokenTurnsJsonFallsBack() throws Exception {
        String token = apiTokenService.issue(register("mturnbad"));
        Long id = create(token, note(null, null, "깨진 문서의 쪽지"));
        entityManager.flush();
        jdbcTemplate.update("UPDATE story SET turns_json = ? WHERE id = ?", "{\"turns\":[{\"text\":", id);
        entityManager.clear();

        call(get("/api/app/margins/" + id), token).andExpect(status().isOk())
                .andExpect(jsonPath("$.turns", hasSize(1)))
                .andExpect(jsonPath("$.turns[0].text").value("깨진 문서의 쪽지"));
    }

    @Test
    @DisplayName("REQ-709 · 낡은 판 PUT은 409이고 차례를 바꾸지 않는다")
    void staleTurnsPutIs409() throws Exception {
        String token = apiTokenService.issue(register("mturnstale"));
        Long id = create(token, note(null, null, "처음"));
        json(put("/api/app/margins/" + id), token, turnsEdit(null, 0, "남은 글", List.of(turn("이 기기 차례", null, null))))
                .andExpect(status().isOk());

        json(put("/api/app/margins/" + id), token, turnsEdit(null, 0, "", List.of(turn("낡은 판의 차례", null, null))))
                .andExpect(status().isConflict());

        call(get("/api/app/margins/" + id), token).andExpect(status().isOk())
                .andExpect(jsonPath("$.revision").value(1))
                .andExpect(jsonPath("$.text").value("이 기기 차례\n\n남은 글"))
                .andExpect(jsonPath("$.turns[0].text").value("이 기기 차례"))
                .andExpect(jsonPath("$.unsent").value("남은 글"));
    }

    // ── 이전 글(설계 2026-12-13-margin-owl-chat §18.3 · PR-S · REQ-755) ──────────────────────────────────────

    private static final String SENT = "2026-12-13T14:40:00.000Z";
    private static final String NOW = "2026-12-13T15:05:00.000Z";

    private static Map<String, Object> version(String text, String at, int n) {
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("text", text);
        if (at != null) v.put("at", at);
        v.put("n", n);
        return v;
    }

    private static Map<String, Object> revised(String text, Integer round, Integer question) {
        Map<String, Object> t = turn(text, round, question);
        t.put("at", NOW);
        t.put("prev", List.of(version("처음 보낸 답", SENT, 0), version("시각 없는 옛 답", null, 1)));
        return t;
    }

    @Test
    @DisplayName("REQ-755 · 차례의 시각과 이전 글이 저장과 응답에 그대로 온다")
    void versionsRoundTrip() throws Exception {
        String token = apiTokenService.issue(register("mver"));
        Long id = create(token, note(null, null, "처음"));

        json(put("/api/app/margins/" + id), token, turnsEdit(null, 0, "", List.of(turn("처음 생각", null, null),
                revised("고친 답", null, null))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value("처음 생각\n\n고친 답"))
                .andExpect(jsonPath("$.turns[1].at").value(NOW))
                .andExpect(jsonPath("$.turns[1].prev", hasSize(2)))
                .andExpect(jsonPath("$.turns[1].prev[0].text").value("처음 보낸 답"))
                .andExpect(jsonPath("$.turns[1].prev[0].at").value(SENT))
                .andExpect(jsonPath("$.turns[1].prev[1].n").value(1));

        call(get("/api/app/margins/" + id), token).andExpect(status().isOk())
                .andExpect(jsonPath("$.turns[1].at").value(NOW))
                .andExpect(jsonPath("$.turns[1].prev[0].text").value("처음 보낸 답"))
                .andExpect(jsonPath("$.turns[1].prev[1].text").value("시각 없는 옛 답"))
                .andExpect(jsonPath("$.turns[1].prev[1].n").value(1));

        Map<String, Object> b = new LinkedHashMap<>();
        b.put("bookId", null);
        b.put("text", "무시될 글");
        b.put("turns", List.of(revised("오프라인에서 고친 생각", null, null)));
        b.put("unsent", "");
        Long created = create(token, JSON.writeValueAsString(b));
        call(get("/api/app/margins/" + created), token).andExpect(status().isOk())
                .andExpect(jsonPath("$.turns[0].at").value(NOW))
                .andExpect(jsonPath("$.turns[0].prev[0].text").value("처음 보낸 답"));
    }

    /** Red가 없는 계약 잠금 — 매퍼 설정이 모르는 키를 거부하게 바뀌면 빨개진다(되돌린 서버가 새 앱의 PUT을 받는다는 전제 — §18.7). */
    @Test
    @DisplayName("REQ-755 · 모르는 키가 든 차례를 PUT해도 받는다")
    void unknownTurnKeysAreAccepted() throws Exception {
        String token = apiTokenService.issue(register("mverzz"));
        Long id = create(token, note(null, null, "처음"));
        Map<String, Object> t = turn("새 앱의 차례", null, null);
        t.put("zz", 1);
        Map<String, Object> v = version("이전", SENT, 0);
        v.put("zz", "x");
        t.put("prev", List.of(v));

        json(put("/api/app/margins/" + id), token, turnsEdit(null, 0, "", List.of(t)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value("새 앱의 차례"));
    }

    @Test
    @DisplayName("M1 · 책 쪽지 목록은 그 책 쪽지만 최근순 — 남의 책 id는 404")
    void bookListing() throws Exception {
        User me = register("mbook");
        String token = apiTokenService.issue(me);
        Book mine = book(me);
        Long first = create(token, note(mine.getId(), null, "첫 쪽지"));
        Long second = create(token, note(mine.getId(), null, "둘째 쪽지"));
        create(token, note(null, null, "책 없는 쪽지"));
        Book others = book(register("mbookother"));

        call(get("/api/app/books/" + mine.getId() + "/margins"), token).andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(2)))
                .andExpect(jsonPath("$[0].id").value(second))
                .andExpect(jsonPath("$[1].id").value(first));
        call(get("/api/app/books/" + others.getId() + "/margins"), token).andExpect(status().isNotFound());
    }
}
