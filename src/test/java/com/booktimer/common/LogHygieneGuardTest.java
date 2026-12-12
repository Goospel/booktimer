package com.booktimer.common;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 로그 위생 래칫(REQ-609) — 로그 문장(여러 줄 포함)이 예외 메시지 · 응답 본문을 통째로 싣는 꼴의 수가 파일별 기준보다 늘지 않게 한다.
 * 음성 판정 전용: 통과는 「늘지 않았다」뿐이다 — 문자열 연결 · {@code {}} 인자로 넘긴 예외 · 스택 트레이스는 못 보고,
 * 끝 주석 안의 {@code ;} 뒤 호출은 더 센다(알려진 과다 계수). 새 줄은 {@link LogCause#of}로 적는다.
 * 기준보다 줄면 통과하고 새 기준을 출력한다 — 그 값으로 BASELINE을 줄여 래칫을 조인다.
 */
class LogHygieneGuardTest {

    private static final Path ROOT = Path.of("src/main/java");
    private static final Pattern STATEMENT = Pattern.compile(
            "(^|[^A-Za-z0-9_])log[.](trace|debug|info|warn|error|at[A-Za-z]*)[(].*?;[ \t]*(//[^\n]*)?$",
            Pattern.MULTILINE | Pattern.DOTALL);
    private static final Pattern MESSAGE_CALL = Pattern.compile(
            "[.](toString|getMessage|getLocalizedMessage|getResponseBodyAsString|getResponseBody)[(][)]|String[.]valueOf[(]");

    /** 2026-12-12 origin/main 6152ef30(23파일 36문장)에 이 PR의 ClaudeWritingAssistant 응답 없음 갈래 수정을 반영해 23파일 35문장. 올리지 않는다 — 줄었으면 출력된 값으로 줄인다. */
    private static final Map<String, Integer> BASELINE = Map.ofEntries(
            Map.entry("com/booktimer/ai/AiBudgetService.java", 1),
            Map.entry("com/booktimer/auth/AppleIdentityVerifier.java", 2),
            Map.entry("com/booktimer/auth/AppleTokenRevoker.java", 1),
            Map.entry("com/booktimer/auth/IdTokenVerifier.java", 2),
            Map.entry("com/booktimer/book/BookNewsCollector.java", 1),
            Map.entry("com/booktimer/book/CoupangDeeplinkClient.java", 1),
            Map.entry("com/booktimer/book/FinishCelebrationService.java", 1),
            Map.entry("com/booktimer/book/GoogleNewsRssClient.java", 2),
            Map.entry("com/booktimer/chat/EncryptedTextConverter.java", 1),
            Map.entry("com/booktimer/personality/GeminiReadingPersonalityNarrator.java", 2),
            Map.entry("com/booktimer/retention/ReadingReminderService.java", 1),
            Map.entry("com/booktimer/session/GoalMetPushService.java", 1),
            Map.entry("com/booktimer/session/ReadingSessionService.java", 1),
            Map.entry("com/booktimer/session/StudyGoalPushService.java", 1),
            Map.entry("com/booktimer/session/StudySessionService.java", 1),
            Map.entry("com/booktimer/study/ClaudeStudyAssistant.java", 2),
            Map.entry("com/booktimer/study/GeminiStudyPlanner.java", 2),
            Map.entry("com/booktimer/study/StudyAiUsageService.java", 2),
            Map.entry("com/booktimer/study/StudyRecallService.java", 2),
            Map.entry("com/booktimer/toss/TossMessengerClient.java", 2),
            Map.entry("com/booktimer/web/GlobalExceptionHandler.java", 2),
            Map.entry("com/booktimer/web/api/AppAuthApiController.java", 1),
            // 응답 없음(AnthropicIoException) 갈래는 클래스 이름만 — OkHttp 메시지가 키를 실을 수 있다(#1437과 같은 이유).
            Map.entry("com/booktimer/writing/ClaudeWritingAssistant.java", 3));

    static int count(String src) {
        Matcher m = STATEMENT.matcher(src);
        int n = 0;
        while (m.find()) {
            if (MESSAGE_CALL.matcher(m.group()).find()) n++;
        }
        return n;
    }

    @Test
    @DisplayName("REQ-609 · 계수기는 한 줄 · 여러 줄 · atWarn · 넓힌 꼴을 세고 이름만 닮은 호출 · LogCause · 다음 문장은 세지 않는다")
    void counterRecognizesShapes() {
        assertThat(count("    log.warn(\"x {}\", e.getMessage());\n")).as("한 줄").isEqualTo(1);
        assertThat(count("    log.warn(\"x {}\",\n            e.toString());\n")).as("두 줄").isEqualTo(1);
        assertThat(count("    log.atWarn().log(\"x {}\", e.getMessage());\n")).as("atWarn").isEqualTo(1);
        assertThat(count("    log.info(\"a; b {}\", e.getMessage()); // 끝 주석\n")).as("문자열 안 ; 와 끝 주석").isEqualTo(1);
        assertThat(count("    log.warn(\"{}\", e.getResponseBodyAsString());\n")).as("응답 본문").isEqualTo(1);
        assertThat(count("    log.info(\"{}\", String.valueOf(x));\n")).as("String.valueOf").isEqualTo(1);
        assertThat(count("    catalog.warn(e.toString());\n")).as("이름만 닮은 호출").isZero();
        assertThat(count("    log.warn(\"x {}\", LogCause.of(e));\n")).as("LogCause").isZero();
        assertThat(count("    log.warn(\"x\"); // 주석\n    foo(e.getMessage());\n")).as("끝 주석 문장 다음 줄").isZero();
    }

    @Test
    @DisplayName("REQ-609 · 로그 문장의 메시지 · 본문 싣는 꼴이 파일별 기준보다 늘지 않았다(음성 판정 전용 — 줄면 통과하고 새 기준을 찍는다)")
    void messageDumpsDoNotGrow() throws IOException {
        Map<String, Integer> now = new TreeMap<>();
        int scanned = 0;
        try (Stream<Path> files = Files.walk(ROOT)) {
            for (Path p : files.filter(f -> f.toString().endsWith(".java")).toList()) {
                scanned++;
                int n = count(Files.readString(p));
                if (n > 0) now.put(ROOT.relativize(p).toString().replace('\\', '/'), n);
            }
        }
        assertThat(scanned).as("src/main/java를 못 읽으면 0건으로 거짓 통과한다 — 작업 폴더가 레포 루트인가").isGreaterThan(100);
        List<String> grown = now.entrySet().stream()
                .filter(e -> e.getValue() > BASELINE.getOrDefault(e.getKey(), 0))
                .map(e -> e.getKey() + " " + BASELINE.getOrDefault(e.getKey(), 0) + " → " + e.getValue())
                .toList();
        if (grown.isEmpty() && !now.equals(BASELINE)) {
            System.out.println("[REQ-609] 기준보다 줄었다 — BASELINE을 이 값으로 줄여 래칫을 조인다:\n" + entries(now));
        }
        assertThat(grown).as("로그에 예외 메시지 · 응답 본문을 통째로 싣지 말고 LogCause.of(e)를 쓴다. 지금 값:\n" + entries(now)).isEmpty();
    }

    private static String entries(Map<String, Integer> m) {
        return m.entrySet().stream().map(e -> "            Map.entry(\"" + e.getKey() + "\", " + e.getValue() + "),")
                .collect(Collectors.joining("\n"));
    }
}
