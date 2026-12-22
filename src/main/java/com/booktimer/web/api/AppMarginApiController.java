package com.booktimer.web.api;

import com.booktimer.blog.BlogViews.NoteSentences;
import com.booktimer.blog.BlogViews.QuoteBoxView;
import com.booktimer.blog.QuoteBox;
import com.booktimer.blog.QuoteBoxService;
import com.booktimer.blog.QuoteBoxService.LinkRequest;
import com.booktimer.book.Book;
import com.booktimer.security.CurrentUserService;
import com.booktimer.story.NoteTurns;
import com.booktimer.story.Story;
import com.booktimer.story.StoryService;
import com.booktimer.user.User;
import com.booktimer.web.api.WritingApiController.AiStep;
import com.booktimer.writing.QuestionLog;
import com.booktimer.writing.WritingAiService;
import com.booktimer.writing.WritingAiService.AiView;
import com.booktimer.writing.WritingService;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * 앱 「책생글」의 여백 쪽지 API(책생글 「여백 + 블로그」 §5.1 · M1) — {@code /api/app/**}는 Bearer 체인이다(토큰 없으면 401).
 *
 * <p>쪽지 = {@code story} 행. v1의 「여백 남기기」와 「이 책으로 글쓰기」를 하나로 합쳤다(D9). 책 없는 쪽지도 된다(C9).
 * 전부 <b>본인 것만</b> — 남의 · 없는 쪽지와 책은 404(존재 비노출). 웹 · 동결 미니앱의 옛 경로({@code /api/stories/**})는 그대로 남는다.
 *
 * <p>에러 계약은 {@link WritingApiController}와 같다: IAE 문구가 그대로 400 본문, {@link ResponseStatusException}의 사유는 평문
 * 본문(404 · 409 · 429 · 503). 응답은 늘 {@code revision}을 준다(앱의 기기 칸 옮기기가 이 판으로 보낸다).
 */
@RestController
public class AppMarginApiController {

    private final CurrentUserService currentUserService;
    private final StoryService storyService;
    private final WritingService writingService;
    private final WritingAiService aiService;
    private final QuoteBoxService quoteBoxService;

    public AppMarginApiController(CurrentUserService currentUserService, StoryService storyService,
                                  WritingService writingService, WritingAiService aiService, QuoteBoxService quoteBoxService) {
        this.currentUserService = currentUserService;
        this.storyService = storyService;
        this.writingService = writingService;
        this.aiService = aiService;
        this.quoteBoxService = quoteBoxService;
    }

    /** 그 책의 쪽지 — 최근순. @return 200 / 404 남의·없는·공부 서재 책 */
    @GetMapping("/api/app/books/{bookId}/margins")
    public List<MarginSummary> ofBook(@PathVariable Long bookId, Principal principal) {
        User user = currentUserService.resolve(principal);
        Book book = writingService.ownedBook(user, bookId);
        return summaries(writingService.margins(user, book));
    }

    /** 책 없는 쪽지 — 최근순(C9). {@code book}은 지금 {@code none}만 받는다. @return 200 / 400 */
    @GetMapping("/api/app/margins")
    public List<MarginSummary> bookless(@RequestParam String book, Principal principal) {
        if (!"none".equals(book)) {
            throw new IllegalArgumentException("book=none만 받아요");
        }
        return summaries(storyService.booklessNotes(currentUserService.resolve(principal)));
    }

    /** 목록의 박스 수는 한 번에 센다(비평 D6 · L8). */
    private List<MarginSummary> summaries(List<Story> notes) {
        Map<Long, Integer> counts = quoteBoxService.noteCounts(notes.stream().map(Story::getId).toList());
        return notes.stream().map(s -> MarginSummary.from(s, counts.getOrDefault(s.getId(), 0))).toList();
    }

    /** @return 200 / 404 남의·없는 쪽지 */
    @GetMapping("/api/app/margins/{id}")
    public MarginView get(@PathVariable Long id, Principal principal) {
        User user = currentUserService.resolve(principal);
        return view(user, storyService.note(user, id));
    }

    /**
     * 첫 저장 때 행을 만든다(J6). 몸에 {@code link}가 있으면 문장 걸기(새 쪽지 + 박스 — 허용 목록이 첫 줄 · §6.6), 없으면 지금 그대로.
     *
     * @return 201 / 400 길이·빈 쪽지·책 없는 옮긴 문장 · 구간 / 403 허용 목록 · 차단(걸기) / 404 남의·없는·공부 서재 책 · 원 글 / 429 시간당 30
     */
    @PostMapping("/api/app/margins")
    public ResponseEntity<MarginView> create(@RequestBody CreateMargin request, Principal principal) {
        User user = currentUserService.resolve(principal);
        Story note = request.link() == null
                ? storyService.createNote(user, request.bookId(), request.quote(), request.text(),
                        turnsOf(request.turns(), request.unsent()))
                : quoteBoxService.hang(user, request.bookId(), request.quote(), request.text(), request.link());
        return ResponseEntity.status(HttpStatus.CREATED).body(view(user, note));
    }

    /** @return 200(revision +1) / 400 / 404 / 409 낡은 판(덮어쓰지 않는다) */
    @PutMapping("/api/app/margins/{id}")
    public MarginView edit(@PathVariable Long id, @RequestBody EditMargin request, Principal principal) {
        User user = currentUserService.resolve(principal);
        return view(user, storyService.editNote(user, id, request.quote(), request.text(), request.revision(),
                request.exported(), turnsOf(request.turns(), request.unsent())), false);
    }

    /** 구조 쓰기는 {@code turns}가 있어야 한다 — {@code turns}가 없는 요청(옛 앱 · 웹)은 {@code unsent}도 무시한다. */
    private static NoteTurns turnsOf(List<NoteTurns.Turn> turns, String unsent) {
        return turns == null ? null : new NoteTurns(turns, unsent);
    }

    /**
     * @param withQuotes 건 박스째 지운다 — 없으면 박스가 있는 쪽지는 409(옛 JS 보호 — REQ-206 · §4.7)
     * @return 204 / 404 남의·없는 쪽지 / 409 건 문장이 있는 쪽지
     */
    @DeleteMapping("/api/app/margins/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id, @RequestParam(required = false) Boolean withQuotes,
                                       Principal principal) {
        storyService.delete(currentUserService.resolve(principal), id, Boolean.TRUE.equals(withQuotes));
        return ResponseEntity.noContent().build();
    }

    /** 쓰고 있는 쪽지에 블로그 문장 붙이기. @return 201 / 403 허용 목록 · 차단 / 404 / 400 10개 · 구간 */
    @PostMapping("/api/app/margins/{id}/quotes")
    public ResponseEntity<MarginView> addQuote(@PathVariable Long id, @RequestBody LinkRequest request, Principal principal) {
        User user = currentUserService.resolve(principal);
        quoteBoxService.addToNote(user, id, request);
        return ResponseEntity.status(HttpStatus.CREATED).body(view(user, storyService.note(user, id)));
    }

    /** 쪽지에서 박스 빼기 — 허용 목록과 무관(내 데이터를 지우는 길). @return 200 / 404 그 쪽지의 박스 아님 / 400 쪽지가 빈다 */
    @DeleteMapping("/api/app/margins/{id}/quotes/{quoteId}")
    public MarginView removeQuote(@PathVariable Long id, @PathVariable Long quoteId, Principal principal) {
        User user = currentUserService.resolve(principal);
        quoteBoxService.removeFromNote(user, id, quoteId);
        return view(user, storyService.note(user, id));
    }

    /** 쪽지 생각의 문장 나누기(내 여백 가져오기). @return 200 / 404 남의 쪽지 */
    @GetMapping("/api/app/margins/{id}/sentences")
    public NoteSentences sentences(@PathVariable Long id, Principal principal) {
        return quoteBoxService.noteSentences(currentUserService.resolve(principal), id);
    }

    /**
     * 쪽지 AI 질문(ASK) · 꼬리 질문(FOLLOW) 한 번 — v1 {@code /drafts/{id}/ai}와 같은 몸 · 같은 상태 코드. 응답에 생각 · 옮긴 문장 ·
     * revision이 없다(REQ-47 · REQ-221 — 앱이 AI 응답으로 입력칸을 채울 재료가 없다).
     *
     * @return 200 / 400 전제조건 / 403 동의 없음 / 404 남의·없는 쪽지 / 409 revision 다름 / 422 거절 / 429 내 하루 몫 / 503
     */
    @PostMapping("/api/app/margins/{id}/ai")
    public AiView ai(@PathVariable Long id, @RequestBody AiStep request, Principal principal) {
        if (request.step() == null) {
            throw new IllegalArgumentException("단계를 골라 주세요");
        }
        return aiService.run(currentUserService.resolve(principal), id, request.step(), request.revision(), request.focus());
    }

    private MarginView view(User user, Story s) {
        return view(user, s, true);
    }

    /** @param withQuotes 거짓이면 {@code quotes} null — 자동저장 PUT은 박스를 다시 그리지 않는다(RK-02 · B2a REQ-268) */
    private MarginView view(User user, Story s, boolean withQuotes) {
        Book book = s.getBook();
        NoteTurns turns = s.turns();
        return new MarginView(s.getId(), book == null ? null : book.getId(), book == null ? null : book.getTitle(),
                s.getQuote(), s.getQuoteSource(), s.getText(), s.getRevision(), QuestionLog.parse(s.getAiLog()),
                s.getAiUpdatedAt(), aiService.remainingToday(user), writingService.aiConsent(user),
                s.getExportedAt() != null, s.getCreatedAt(), s.getUpdatedAt(),
                withQuotes ? quoteBoxService.views(QuoteBox.Owner.NOTE, s.getId(), user) : null, turns.turns(), turns.unsent());
    }

    /** IAE 문구가 그대로 400 본문(text/plain — 반사 XSS 방지, charset 명시는 한글 깨짐 방지). */
    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<String> badRequest(IllegalArgumentException e) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .contentType(new MediaType(MediaType.TEXT_PLAIN, StandardCharsets.UTF_8))
                .body(e.getMessage());
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<String> plainText(ResponseStatusException e) {
        return AppAuthApiController.plainTextError(e);
    }

    // ── DTO (엔티티 직렬화 금지 — 평탄 record 화이트리스트 · 필드 이름이 앱 types.ts의 단일 출처) ──────────

    /**
     * @param bookId 독서 서재 책 id — 없으면 책 없는 쪽지(C9) · 공부 서재 id는 404
     * @param link   블로그 문장 걸기(B1b) — 옛 JS는 보내지 않는다(없으면 지금과 같은 쪽지)
     * @param turns  여백 채팅 차례(있으면 {@code text}는 무시하고 이은 글을 저장 · 새 쪽지라 질문 참조는 지워진다) — 옛 앱은 보내지 않는다
     * @param unsent 아직 안 보낸 입력칸 글 — {@code turns}가 없으면 무시한다
     */
    public record CreateMargin(Long bookId, String quote, String text, LinkRequest link, List<NoteTurns.Turn> turns,
                               String unsent) {}

    /**
     * @param revision 클라가 마지막으로 받은 판 — 서버 값과 다르면 409
     * @param exported 공유 시트가 「보냄」을 돌려줄 때만 true(C8). 래퍼 Boolean — 빠진 요청이 실패하지 않게
     * @param turns    여백 채팅 차례 — 있으면 {@code text}는 무시하고 이은 글을 저장한다. 없으면 옛 고치기(글이 바뀌면 차례 구조를 버린다 — REQ-704)
     * @param unsent   아직 안 보낸 입력칸 글 — {@code turns}가 없으면 무시한다
     */
    public record EditMargin(String quote, String text, int revision, Boolean exported, List<NoteTurns.Turn> turns,
                             String unsent) {}

    /**
     * 목록 한 줄 — 생각 본문 없이 미리보기만(쪽지가 1만 자까지라 목록이 무거워지지 않게).
     *
     * @param quoteSource 서재 「책 없는 여백」 줄의 출처(J84 — F1 확인 질문 3)
     * @param preview     생각의 공백 · 줄바꿈 덩어리를 공백 하나로 접은 앞 80자(옮긴 글의 「옛 제목 + 빈 줄 + 본문」이 첫 줄에서 끊기지 않게)
     */
    public record MarginSummary(Long id, Long bookId, String quote, String quoteSource, String preview, int chars,
                                boolean hasAi, boolean exported, Instant createdAt, Instant updatedAt, int quoteCount) {
        static MarginSummary from(Story s, int quoteCount) {
            String folded = s.getText().strip().replaceAll("\\s+", " ");
            return new MarginSummary(s.getId(), s.getBook() == null ? null : s.getBook().getId(), s.getQuote(),
                    s.getQuoteSource(), StoryService.cut(folded, 80), s.getText().length(), s.getAiLog() != null,
                    s.getExportedAt() != null, s.getCreatedAt(), s.getUpdatedAt(), quoteCount);
        }
    }

    /**
     * 쪽지 한 장(생각 포함).
     *
     * @param quoteSource      옮긴 문장의 『제목』 · 저자 스냅샷 — 책을 지워도 남는다(J84)
     * @param questions        받은 질문 기록 — 없으면 rounds = []
     * @param aiRemainingToday 오늘 남은 글쓰기 AI 몫({@code Kind.WRITE})
     * @param exported         한 번이라도 내보냈나(C8)
     * @param quotes           이 쪽지에 건 블로그 문장 박스 — label 순(B1b · REQ-207). PUT(자동저장) 응답은 null = 바뀌지 않음 —
     *                         박스를 다시 그리지 않는다(RK-02 · B2a REQ-268). GET · 만들기 · 붙이기 · 빼기 응답만 싣는다
     * @param turns            여백 채팅 차례 — 질문 글자 없이 {@code questions}의 번호만 가리킨다. 옛 쪽지는 글 전체 한 차례(빈 글이면 [])
     * @param unsent           아직 안 보낸 입력칸 글 — 옛 쪽지는 ""
     */
    public record MarginView(Long id, Long bookId, String bookTitle, String quote, String quoteSource, String text,
                             int revision, QuestionLog questions, Instant aiUpdatedAt, int aiRemainingToday,
                             boolean aiConsent, boolean exported, Instant createdAt, Instant updatedAt,
                             List<QuoteBoxView> quotes, List<NoteTurns.Turn> turns, String unsent) {}
}
