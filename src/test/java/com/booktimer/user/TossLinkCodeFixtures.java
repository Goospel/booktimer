package com.booktimer.user;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Locale;
import java.util.UUID;

/**
 * 토스 연결 코드({@code LINK_TOSS}) 행 픽스처 — 웹 발급 문을 닫은 뒤(미니앱 철수 PR-1)에도
 * 소비 쪽({@code /api/toss/link} · 목적 분리 · 일회용)을 재려고 행을 직접 만든다.
 * 해시 규칙은 {@link TossLinkCodeService}와 같다(SHA-256 hex 소문자).
 */
public final class TossLinkCodeFixtures {

    private TossLinkCodeFixtures() {
    }

    /** LINK_TOSS 행을 저장하고 사용자가 옮겨 적을 평문 코드를 돌려준다. */
    public static String saveLinkTossCode(TossLinkCodeRepository repository, User user, Instant expiresAt) {
        String raw = UUID.randomUUID().toString().replace("-", "").substring(0, 8).toUpperCase(Locale.ROOT);
        repository.save(TossLinkCode.issue(user, sha256(raw), expiresAt, TossLinkCode.Purpose.LINK_TOSS));
        return raw;
    }

    private static String sha256(String raw) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
