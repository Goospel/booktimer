package com.booktimer.config;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.util.Properties;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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

    @Test
    @DisplayName("REQ-05 · 로컬 카카오 운영 키 칸은 값 리터럴 없이 application.properties의 비지 않은 키를 가리킨다(비면 카카오 로그인 503)")
    void kakaoNativeKeyResolvesWithoutLiteral() throws Exception {
        Properties local = load("/application-local.properties");
        // 클래스패스의 application.properties는 테스트용(H2)이 가린다 — main 원본을 연다
        Properties base = new Properties();
        try (var r = java.nio.file.Files.newBufferedReader(java.nio.file.Path.of("src/main/resources/application.properties"))) {
            base.load(r);
        }
        String v = local.getProperty("booktimer.kakao.native-app-key");
        assertThat(v).as("카카오 운영 키 줄이 없다 — IdTokenVerifier.kakaoFromProperties가 null").isNotNull();
        Matcher m = Pattern.compile("\\$\\{([^:}]+)}").matcher(v);
        assertThat(m.matches()).as("값 리터럴(gitleaks) 대신 ${…} 참조여야 한다: " + v).isTrue();
        assertThat(base.getProperty(m.group(1))).as(m.group(1) + "가 application.properties에서 비었다").isNotBlank();
    }

    private Properties load(String path) throws Exception {
        Properties p = new Properties();
        try (InputStream in = getClass().getResourceAsStream(path)) {
            assertThat(in).as(path).isNotNull();
            p.load(new java.io.InputStreamReader(in, java.nio.charset.StandardCharsets.UTF_8));
        }
        return p;
    }
}
