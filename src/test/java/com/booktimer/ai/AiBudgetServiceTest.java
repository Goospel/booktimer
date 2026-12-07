package com.booktimer.ai;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;

import java.io.IOException;
import java.lang.reflect.Constructor;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** 월 원가 상한 프로퍼티(2026-12-06 계획 REQ-07) — 글쓰기 · 공부가 나눠 쓰는 키 하나. 순수(Spring 없음). */
class AiBudgetServiceTest {

    @Test
    @DisplayName("REQ-07 · 월 상한은 booktimer.ai.monthly-budget-usd 하나이고 기본값 100이 설정 파일과 코드에서 같다")
    void singleKeyWithSameDefault() throws IOException {
        List<String> lines = Files.readAllLines(Path.of("src/main/resources/application.properties"), StandardCharsets.UTF_8);

        assertThat(lines).contains("booktimer.ai.monthly-budget-usd=${BOOKTIMER_AI_MONTHLY_BUDGET_USD:100}");
        assertThat(lines).noneMatch(l -> l.startsWith("booktimer.writing.monthly-budget-usd"));
        assertThat(valueDefaults(AiBudgetService.class)).contains("${booktimer.ai.monthly-budget-usd:100}");
    }

    private static List<String> valueDefaults(Class<?> type) {
        return Arrays.stream(type.getConstructors()).map(Constructor::getParameters).flatMap(Arrays::stream)
                .map(p -> p.getAnnotation(Value.class)).filter(v -> v != null).map(Value::value).toList();
    }
}
