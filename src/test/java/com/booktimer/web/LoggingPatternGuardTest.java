package com.booktimer.web;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * REQ-611 — 로그 줄의 [요청ID] 칸. 테스트 리소스의 같은 이름 파일이 main을 가려서 시험 컨텍스트는 main 값을 못 본다
 * ({@code BlogConfigGuardTest}와 같은 까닭) — 그래서 두 파일의 글자를 직접 읽어 같은 값인지 잰다.
 */
class LoggingPatternGuardTest {

    static final String EXPECTED = "%correlationId{requestId(16)}";
    private static final Pattern LINE = Pattern.compile("^logging\\.pattern\\.correlation=(.*?)\\r?$", Pattern.MULTILINE);

    /** 그 키의 값 — 줄이 없거나 둘 이상이면 null(.properties는 뒤 값이 이긴다). */
    static String correlationOf(String properties) {
        Matcher m = LINE.matcher(properties);
        String found = null;
        int count = 0;
        while (m.find()) {
            found = m.group(1);
            count++;
        }
        return count == 1 ? found : null;
    }

    @Test
    @DisplayName("REQ-611 · main과 test 설정의 correlation 패턴이 같다")
    void mainAndTestShareCorrelationPattern() throws IOException {
        String main = correlationOf(Files.readString(Path.of("src/main/resources/application.properties")));
        String test = correlationOf(Files.readString(Path.of("src/test/resources/application.properties")));
        assertThat(main).isEqualTo(EXPECTED);
        assertThat(test).isEqualTo(main);
        // 양성 대조 — 줄이 없는 글 · 같은 키가 둘인 글은 이 가드를 통과하지 못한다
        assertThat(correlationOf("spring.application.name=x\n")).isNull();
        assertThat(correlationOf("logging.pattern.correlation=" + EXPECTED + "\nlogging.pattern.correlation=x\n")).isNull();
    }
}
