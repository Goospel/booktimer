package com.booktimer.config;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.util.Properties;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 로컬 시험 서버 설정(시험 환경 설계 2026-12-14 · REQ-06) — 공개 레포의 application-local.properties엔 비밀 키 이름이 없다.
 * 비밀(Claude 키 · 카카오 REST 키)은 레포 밖 ~/.booktimer/local.properties에서만 import한다.
 */
class LocalProfileConfigTest {

    @Test
    @DisplayName("REQ-06 · application-local.properties에 비밀 키 이름이 없다(양성 대조: 애플 번들 ID 줄은 있다)")
    void noSecretKeysInRepoLocalProfile() throws Exception {
        Properties props = new Properties();
        try (InputStream in = getClass().getResourceAsStream("/application-local.properties")) {
            assertThat(in).as("application-local.properties를 못 읽었다").isNotNull();
            props.load(in);
        }
        // 양성 대조 — 빈 파일 · 엉뚱한 파일을 읽고 통과하지 않게
        assertThat(props.getProperty("booktimer.apple.bundle-id")).as("그 파일을 못 읽었다").isNotBlank();
        assertThat(props.stringPropertyNames())
                .noneMatch(k -> k.matches("(?i).*(api-key|secret|password|p8|private|token).*"));
    }
}
