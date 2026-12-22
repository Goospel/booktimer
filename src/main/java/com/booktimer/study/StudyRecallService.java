package com.booktimer.study;

import com.booktimer.ai.AiBudgetService;
import com.booktimer.book.StudyBook;
import com.booktimer.study.ClaudeStudyAssistant.ImagePart;
import com.booktimer.study.ClaudeStudyAssistant.RecallAnalysis;
import com.booktimer.study.ClaudeStudyAssistant.RecallInput;
import com.booktimer.study.ClaudeStudyAssistant.Transcript;
import com.booktimer.study.StudyAi.AiResult;
import com.booktimer.study.StudyAi.Failure;
import com.booktimer.study.StudyAiUsage.Kind;
import com.booktimer.user.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * 백지복습 유스케이스 — 저장(하루 한 장 upsert)과 분석(승인 · 상한 · 외부 호출 · 환불).
 *
 * <p>{@link #analyze}의 <b>순서가 이 클래스의 설계</b>다:
 * ① 승인 게이트 → ② 대상 확인 → ③ 재분석 차단 → ④ 키 확인 → ⑤ 월 원가 상한 → ⑥ 하루 몫 선점 → ⑦ 외부 호출 →
 * ⑧ 원가 가산 · 확정 원가가 0인 실패만 환불(무응답 · HTTP 오류).
 * 게이트가 맨 앞인 것은 두 가지를 위해서다 — 미승인 사용자에게 「AI가 꺼졌다」가 아니라 「승인이 필요하다」를
 * 말해야 하고, 승인되지 않은 요청이 상한 행을 만들거나 어댑터를 부르면 안 된다.
 *
 * <p>{@code SUPPORTS}로 도는 것은 <b>외부 호출을 트랜잭션 밖에 두기 위해서</b>다({@code
 * ReadingPersonalityService.reanalyze} 선례) — 90초짜리 호출이 DB 커넥션을 붙잡고 있으면 안 된다.
 * 쓰기는 리포지터리 메서드가 자기 트랜잭션으로 처리한다.
 */
@Service
@Transactional(propagation = Propagation.SUPPORTS)
public class StudyRecallService {

    private static final Logger log = LoggerFactory.getLogger(StudyRecallService.class);

    // Boot 4 모듈러 autoconfig라 ObjectMapper 빈이 없다(T-022) — 자체 인스턴스(스레드 안전·재사용).
    private static final ObjectMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<List<String>> STRING_LIST = new TypeReference<>() { };

    /**
     * 받아 주는 사진 형식 — heic는 <b>일부러 빠져 있다</b>(Claude가 못 받고, 화면의 canvas 재인코딩이
     * 어차피 JPEG로 만들어 준다).
     */
    private static final Set<String> ALLOWED_IMAGE_TYPES = Set.of("image/jpeg", "image/png", "image/webp");

    /**
     * 사진 한 장의 상한 — 전사·필기 사진({@link StudyNoteService#uploadImage}) 둘 다.
     * 전역 {@code spring.servlet.multipart.max-file-size}·413 문구와 <b>같은 값</b>이어야 한다.
     */
    static final long MAX_IMAGE_BYTES = 3L * 1024 * 1024;

    /** 월 원가 상한(글쓰기와 공용)에 닿았을 때 — 503 본문이 웹 상태줄에 그대로 뜬다(pure.ts errorMessage). */
    private static final String MONTHLY_BUDGET_EXHAUSTED =
            "이번 달은 AI 요청이 많아 멈췄어요 — 다음 달 1일 오전 9시(한국 시간)에 다시 열려요";

    private final StudyRecallRepository recallRepository;
    private final StudyAiAccessService accessService;
    private final StudyAiUsageService usageService;
    private final ClaudeStudyAssistant assistant;
    private final StudyNoteService noteService;
    private final AiBudgetService budget;
    private final Clock clock;

    public StudyRecallService(StudyRecallRepository recallRepository,
                              StudyAiAccessService accessService,
                              StudyAiUsageService usageService,
                              ClaudeStudyAssistant assistant,
                              StudyNoteService noteService,
                              AiBudgetService budget,
                              Clock clock) {
        this.recallRepository = recallRepository;
        this.accessService = accessService;
        this.usageService = usageService;
        this.assistant = assistant;
        this.noteService = noteService;
        this.budget = budget;
        this.clock = clock;
    }

    public Optional<StudyRecall> find(User user, LocalDate date) {
        return recallRepository.findByUserAndRecallDate(user, date);
    }

    /**
     * 달력이 그릴 구간의 글들 — 전달 말일부터 당기는 것은 호출부 몫이다({@code hasQuestions} 표식이
     * 다음날에 서기 때문, 리포지터리 javadoc).
     */
    public List<StudyRecall> between(User user, LocalDate from, LocalDate to) {
        return recallRepository.findByUserAndRecallDateBetweenOrderByRecallDateAsc(user, from, to);
    }

    /**
     * 그날의 글을 저장한다(없으면 새로, 있으면 덮어쓰기).
     *
     * <p><b>승인과 무관하다</b> — AI를 쓰지 않는 글쓰기라 막을 이유가 없고, 그래야 「AI 없이 저장만」이라는
     * 폴백이 실제로 성립한다.
     *
     * @throws IllegalArgumentException 미래 날짜 · 빈 본문 · 길이 위반(문구가 그대로 400 본문)
     */
    @Transactional
    public StudyRecall save(User user, LocalDate date, StudyBook book, String subject, String scope,
                            String body, StudyRecall.Source source) {
        if (date == null) {
            throw new IllegalArgumentException("날짜가 없어요");
        }
        if (date.isAfter(StudyDates.today(user, clock))) {
            throw new IllegalArgumentException("아직 오지 않은 날은 쓸 수 없어요");
        }
        StudyRecall recall = recallRepository.findByUserAndRecallDate(user, date)
                .map(existing -> {
                    existing.rewrite(book, subject, scope, body, source);
                    return existing;
                })
                .orElseGet(() -> StudyRecall.of(user, date, book, subject, scope, body, source));
        return recallRepository.save(recall);
    }

    /**
     * 그날의 글을 분석한다 — 정리 · 구멍 · 다음날 복습문제.
     *
     * @throws ResponseStatusException 403 미승인 · 404 없음 · 409 이미 분석됨 · 429 오늘 몫 소진 ·
     *                                 503 AI 꺼짐·응답 없음 · 이번 달 원가 상한
     */
    public StudyRecall analyze(User user, LocalDate date) {
        accessService.requireApproved(user); // ① 게이트가 가장 앞 — 키 검사·상한 선점보다 먼저다

        StudyRecall recall = find(user, date)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "쓴 글을 찾을 수 없습니다"));
        if (recall.isAnalyzed()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "이미 분석한 글이에요");
        }
        if (!assistant.isEnabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "AI 기능이 꺼져 있어요");
        }

        // 하루 몫 선점보다 **앞**: 정답지(그 책의 필기)를 먼저 모은다. 상한 선점 뒤로 옮기면, 필기 조회가 실패한
        // 사용자는 분석을 못 받은 채 오늘 몫을 잃는다 — 환불 경로는 어댑터 실패에만 붙어 있어 여기까지
        // 닿지 않는다. 「사용자 몫을 깎기 전에 깎을 값어치가 있는지 확정한다」는 순서 규율이다.
        String notes = notesFor(user, recall);

        // 시각을 한 번만 읽는다 — 사용자 몫·전역 몫이 같은 UTC 날짜 키를 봐야 하고, 선점과 환불이
        // 같은 now로 짝을 이뤄야 한다(둘이 갈리면 환불이 없는 행을 깎아 조용히 아무 일도 안 한다).
        Instant now = clock.instant();
        if (!budget.hasRoom(now)) { // 하루 몫 선점보다 앞 — 막힐 요청이 몫을 깎았다 되돌리는 일을 만들지 않는다(글쓰기 ⑥과 같은 자리)
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, MONTHLY_BUDGET_EXHAUSTED);
        }
        // switch **식**이라 컴파일러가 망라성을 강제한다 — switch 문으로 두면 Grant에 값이
        // 추가될 때 경고 없이 **그대로 유료 호출로 진행**한다(리뷰 실측: javac -Xlint:all 무경고).
        // 상한을 우회하는 문이 미래의 한 줄 추가로 조용히 열리는 자리다.
        boolean granted = switch (usageService.tryConsumeBoth(user, now, Kind.ANALYZE)) {
            case USER_EXHAUSTED -> throw new ResponseStatusException(
                    HttpStatus.TOO_MANY_REQUESTS, "오늘 몫을 다 썼어요 — 한국 시간 오전 9시에 다시 채워져요");
            case GLOBAL_EXHAUSTED -> throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE, "오늘은 AI 요청이 많아 잠시 멈췄어요 — 내일 다시 해 주세요");
            case OK -> true;
        };
        assert granted;

        AiResult<RecallAnalysis> result = assistant.analyzeRecall(
                new RecallInput(recall.getSubject(), recall.getScopeText(), recall.getBody(), notes));
        // 분기 전에 한 번 — 성공 · 실패 모두 응답을 받았으면 돈이 나갔다(0이면 아무것도 안 한다).
        // 환불보다 앞인 것은 의도다: 가산이 예외면 환불도 건너뛰어, 계량기가 고장 난 채 같은 호출이 되풀이되지 않는다(닫힌 쪽 실패).
        budget.add(now, result.costMicroUsd());
        if (!result.ok()) {
            usageService.refundBothUnlessCharged(user, now, Kind.ANALYZE, result.chargedMicroUsd());
            throw failure(result.failure());
        }
        Optional<RecallAnalysis> analysis = ClaudeStudyAssistant.normalize(result.value());
        if (analysis.isEmpty()) {
            // 형식은 맞는데 담을 값이 없다 — 저장하면 화면이 빈 칸으로 채워진다. 실패로 취급한다 — 몫은 확정 원가가 0일 때만 돌려준다(refundBothUnlessCharged).
            log.warn("Claude 분석 결과가 비어 저장하지 않는다 — user={}", user.getId());
            usageService.refundBothUnlessCharged(user, now, Kind.ANALYZE, result.chargedMicroUsd());
            throw failure(Failure.UNAVAILABLE);
        }
        recall.applyAnalysis(analysis.get().summary(), encode(analysis.get().holes()),
                encode(analysis.get().questions()), assistant.model(), clock.instant());
        return recallRepository.save(recall);
    }

    /**
     * 채점 기준이 되는 정답지 — <b>그 글에 걸린 책의 필기</b>를 최근순으로 상한까지.
     *
     * <p>이 값이 있고 없고가 구멍 판정의 성격을 바꾼다: 없으면 「범위」 한 줄로 추측하고, 있으면
     * <b>필기와 대조</b>한다. 그래서 없을 때 빈 문자열이 아니라 {@code null}을 주는 것이 계약이다 —
     * 어댑터가 「필기 없음」을 모델에게 <b>말해야</b> 하기 때문이다(빈 블록은 아무 말도 안 하는 것이고,
     * 그러면 모델이 울타리를 제 마음대로 넓힌다).
     *
     * <p>날짜 헤더는 <b>유저 타임존</b>으로 읽는다 — UTC로 찍으면 아침에 적은 필기가 전날로 보인다.
     */
    private String notesFor(User user, StudyRecall recall) {
        StudyBook book = recall.getBook();
        if (book == null) {
            return null;
        }
        String text = noteService.reference(user, book).text(StudyDates.zone(user));
        return text.isBlank() ? null : text;
    }

    /**
     * 사진에 손으로 쓴 메모를 읽어 <b>텍스트만</b> 돌려준다 — 서버는 사진을 저장하지 않는다.
     *
     * <p>순서는 {@link #analyze}와 같다: ① 승인 → ② 요청 검증 → ③ 키 → ④ 월 원가 상한 → ⑤ 하루 몫 선점 → ⑥ 호출 →
     * ⑦ 원가 가산 · 확정 원가가 0인 실패만 환불. 검증이 상한보다 앞인 것은 <b>잘못 만든 요청으로 오늘 몫을 잃지 않게</b> 하기 위해서다.
     *
     * <p><b>여기가 사진의 수명 전부다.</b> 바이트를 메모리로 읽어 {@link ClaudeStudyAssistant.ImagePart}로
     * 옮기고, 호출이 끝나면 참조를 놓는다 — 디스크·DB·객체 저장소 어디에도 쓰지 않고, 반환값에도 담기지
     * 않는다. 저장되는 것은 사용자가 화면에서 확인·수정한 뒤 {@link #save}로 다시 보내는 텍스트뿐이다.
     *
     * @return 읽어 낸 글(사용자 확인 전이라 아직 아무 데도 저장되지 않았다)
     * @throws ResponseStatusException 403 미승인 · 400 장수·형식·읽기 실패 · 413 용량 · 429 · 503(이번 달 원가 상한 포함)
     */
    public Transcript transcribe(User user, List<MultipartFile> images) {
        accessService.requireApproved(user); // ① 게이트가 가장 앞 — 검증·상한·호출보다 먼저다

        List<ImagePart> parts = toImageParts(images);
        if (!assistant.isEnabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "AI 기능이 꺼져 있어요");
        }

        Instant now = clock.instant();
        if (!budget.hasRoom(now)) { // 하루 몫 선점보다 앞(analyze와 같은 자리)
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, MONTHLY_BUDGET_EXHAUSTED);
        }
        // switch **식**이라 컴파일러가 망라성을 강제한다 — switch 문으로 두면 Grant에 값이
        // 추가될 때 경고 없이 **그대로 유료 호출로 진행**한다(리뷰 실측: javac -Xlint:all 무경고).
        // 상한을 우회하는 문이 미래의 한 줄 추가로 조용히 열리는 자리다.
        boolean granted = switch (usageService.tryConsumeBoth(user, now, Kind.TRANSCRIBE)) {
            case USER_EXHAUSTED -> throw new ResponseStatusException(
                    HttpStatus.TOO_MANY_REQUESTS, "오늘 몫을 다 썼어요 — 한국 시간 오전 9시에 다시 채워져요");
            case GLOBAL_EXHAUSTED -> throw new ResponseStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE, "오늘은 AI 요청이 많아 잠시 멈췄어요 — 내일 다시 해 주세요");
            case OK -> true;
        };
        assert granted;

        AiResult<Transcript> result = assistant.transcribe(parts);
        budget.add(now, result.costMicroUsd()); // 분기 전에 한 번 · 환불보다 앞(analyze와 같은 이유)
        if (!result.ok()) {
            usageService.refundBothUnlessCharged(user, now, Kind.TRANSCRIBE, result.chargedMicroUsd());
            throw photoFailure(result.failure());
        }
        Optional<Transcript> transcript = ClaudeStudyAssistant.normalize(result.value());
        if (transcript.isEmpty()) {
            // 읽은 글도 없고 「못 읽었다」는 답도 아니다 — 빈 textarea를 「다 읽었다」고 말할 수 없다.
            log.warn("Claude 전사 결과가 비어 돌려주지 않는다 — user={}", user.getId());
            usageService.refundBothUnlessCharged(user, now, Kind.TRANSCRIBE, result.chargedMicroUsd());
            throw photoFailure(Failure.UNAVAILABLE);
        }
        return transcript.get();
    }

    /**
     * 업로드를 검증하고 <b>메모리로</b> 옮긴다.
     *
     * <p>{@code getBytes()}로 읽는 것이 무저장 규칙의 마지막 고리다 — 파일 핸들·경로를 서비스 밖으로
     * 내보내지 않으므로, 사진을 어디에 남길 수 있는 코드 경로가 아예 없다. 파싱 단계의 임시파일도
     * {@code spring.servlet.multipart.file-size-threshold}가 막는다(그쪽 프로퍼티 주석).
     */
    private static List<ImagePart> toImageParts(List<MultipartFile> images) {
        List<MultipartFile> files = images == null ? List.of()
                : images.stream().filter(f -> f != null && !f.isEmpty()).toList();
        if (files.isEmpty()) {
            throw new IllegalArgumentException("사진을 한 장 이상 올려 주세요");
        }
        if (files.size() > ClaudeStudyAssistant.MAX_IMAGES) {
            throw new IllegalArgumentException("사진은 " + ClaudeStudyAssistant.MAX_IMAGES + "장까지 올릴 수 있어요");
        }
        List<ImagePart> parts = new ArrayList<>(files.size());
        for (MultipartFile file : files) {
            if (!ALLOWED_IMAGE_TYPES.contains(file.getContentType())) {
                // iOS가 기본으로 내놓는 heic가 여기 온다 — 화면은 애초에 accept로 걸러 두지만, 그건 힌트다.
                throw new IllegalArgumentException("JPG·PNG로 올려 주세요");
            }
            if (file.getSize() > MAX_IMAGE_BYTES) {
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "사진은 3MB 이하로 올려 주세요");
            }
            try {
                parts.add(new ImagePart(file.getContentType(), file.getBytes()));
            } catch (IOException e) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "사진을 읽을 수 없어요");
            }
        }
        return parts;
    }

    /**
     * 사진 경로의 실패 문구 — <b>글 경로와 다르다</b>.
     *
     * <p>{@code BAD_INPUT}이 갈리는 자리다: 글은 「이 글은 분석할 수 없어요」, 사진은 「사진을 읽을 수
     * 없어요」. 문구를 한 곳에 합치면 사용자가 무엇을 고쳐야 하는지 알 수 없다.
     */
    private static ResponseStatusException photoFailure(Failure failure) {
        return switch (failure) {
            case DISABLED -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "AI 기능이 꺼져 있어요");
            case RATE_LIMITED -> new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "잠시 후 다시 시도해 주세요");
            case BAD_INPUT -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "사진을 읽을 수 없어요");
            case UNAVAILABLE, NO_RESPONSE -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "사진을 읽지 못했어요 — 잠시 후 다시 시도해 주세요");
        };
    }

    /** 오늘 남은 분석 몫 — 화면이 버튼 옆에 그린다. */
    public int remainingAnalyze(User user) {
        return usageService.remaining(user, clock.instant(), Kind.ANALYZE);
    }

    /** 오늘 남은 전사 몫 — 화면이 「읽어 오기 (N회 남음)」을 그리고 0이면 버튼을 잠근다. */
    public int remainingTranscribe(User user) {
        return usageService.remaining(user, clock.instant(), Kind.TRANSCRIBE);
    }

    /**
     * 어댑터의 실패 갈래를 HTTP로 옮긴다.
     *
     * <p>{@code BAD_INPUT}이 「사진」을 말하지 않는 것에 유의 — 이 문은 글만 다룬다. 사진 문구는 전사
     * 엔드포인트가 붙는 판에서 그쪽이 든다(문구는 <b>엔드포인트마다</b> 다르다).
     */
    private static ResponseStatusException failure(Failure failure) {
        return switch (failure) {
            case DISABLED -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "AI 기능이 꺼져 있어요");
            case RATE_LIMITED -> new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "잠시 후 다시 시도해 주세요");
            case BAD_INPUT -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "이 글은 분석할 수 없어요");
            case UNAVAILABLE, NO_RESPONSE -> new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "AI 응답을 받지 못했어요 — 글은 저장돼 있어요");
        };
    }

    /** 목록을 JSON 배열 문자열로. 실패할 자리가 아니지만(문자열 배열) 조용히 null을 남기지 않는다. */
    static String encode(List<String> values) {
        try {
            return JSON.writeValueAsString(values == null ? List.of() : values);
        } catch (Exception e) {
            log.warn("분석 결과 직렬화 실패: {}", e.toString());
            return "[]";
        }
    }

    /** 저장된 JSON 배열을 읽는다. 깨진 값은 빈 목록으로 — 옛 행 하나가 화면을 깨뜨리지 않는다. */
    public static List<String> decode(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return JSON.readValue(json, STRING_LIST);
        } catch (Exception e) {
            log.warn("분석 결과 파싱 실패: {}", e.toString());
            return List.of();
        }
    }
}
