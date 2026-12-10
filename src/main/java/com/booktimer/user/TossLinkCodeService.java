package com.booktimer.user;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

/**
 * 계정 연결 코드의 발급·소비 (설계 §2.2 ⓐ).
 *
 * <p>웹 설정에서 로그인 상태로 발급한 코드를 앱에 입력하면 그 계정에 Apple 신원이 붙는다({@code LINK_APPLE}).
 * 웹 → 토스 연결 코드 발급은 미니앱 철수로 닫았다 — 남은 LINK_TOSS 행의 소비({@code POST /api/toss/link})는
 * 미니앱 종료 뒤 토스 로그인과 함께 걷는다.
 *
 * <p>코드는 <b>사람이 눈으로 옮겨 적는</b> 값이라 혼동 문자(0/O, 1/I/L)를 뺀 알파벳으로 8자를 만든다.
 * 짧은 만큼 엔트로피가 낮으므로(≈32^8) 방어는 <b>TTL 5분 + 일회용 + 레이트리밋</b> 세 겹이다 —
 * 어느 하나도 단독으로는 충분하지 않다.
 */
@Service
@Transactional
public class TossLinkCodeService {

    private static final SecureRandom RANDOM = new SecureRandom();

    /** 혼동 문자를 뺀 코드 알파벳(0·O·1·I·L 제외) — 전화로 불러주거나 손으로 옮겨 적어도 틀리지 않게. */
    private static final String ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
    private static final int CODE_LENGTH = 8;

    /** 코드 수명 — 발급 화면을 보며 바로 입력하는 값이라 짧게 잡는다. */
    public static final Duration TTL = Duration.ofMinutes(5);

    private final TossLinkCodeRepository repository;
    private final Clock clock;

    public TossLinkCodeService(TossLinkCodeRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    /**
     * 아이폰 앱 연결 코드({@code LINK_APPLE})를 발급한다 — 앱 「웹에서 쓰던 계정이 있어요」에 입력하면 이 계정에 Apple 신원이
     * 붙는다(v1 REQ-06). 이미 Apple이 붙은 계정은 거부한다({@code apple_sub}는 once-set — 설정 화면이 버튼을 숨기지만 방어는 여기).
     *
     * <p>토스 없이 로그인할 수 없는 계정({@link User#canSignInWithoutToss} = false)도 거부한다 — Apple이 붙은 뒤 토스 연결이
     * 끊기면 SEVERED로 남아, 앱 탈퇴는 웹 계정이라 409로 막히고 웹 설정은 열 수단이 없는 계정이 된다.
     *
     * @throws AppleLinkConflictException 이미 Apple 신원이 붙어 있거나 토스 없이 로그인할 수 없는 계정인 경우
     */
    public String issueAppLink(User user) {
        if (user.getAppleSub() != null) {
            throw new AppleLinkConflictException(AppleLinkConflictException.ACCOUNT_LINKED);
        }
        if (!user.canSignInWithoutToss()) {
            throw new AppleLinkConflictException(AppleLinkConflictException.TOSS_ONLY);
        }
        return issue(user, TossLinkCode.Purpose.LINK_APPLE);
    }

    /**
     * 무효화 + 생성 — 평문을 돌려주고(화면에만 노출) DB엔 해시·만료를 저장하며, 같은 사용자의 기존 미사용 코드는
     * 무효화해 항상 하나만 유효하게 둔다. 발급은 LINK_APPLE 하나다 — 웹 → 토스 연결 코드({@code LINK_TOSS}) 발급은
     * 미니앱 철수로(2026-12), 토스 → 웹 로그인 코드({@code WEB_LOGIN}) 발급은 2026-10에(서비스 오픈 정책 §2-2) 닫았다.
     * 무효화는 목적을 가리지 않아, 남아 있던 옛 LINK_TOSS · WEB_LOGIN 미사용 행도 함께 닫는다.
     */
    private String issue(User user, TossLinkCode.Purpose purpose) {
        Instant now = clock.instant();
        List<TossLinkCode> previous = repository.findByUserAndUsedAtIsNull(user);
        for (TossLinkCode code : previous) {
            code.markUsed(now);
        }
        repository.saveAll(previous);

        StringBuilder code = new StringBuilder(CODE_LENGTH);
        for (int i = 0; i < CODE_LENGTH; i++) {
            code.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        String rawCode = code.toString();
        repository.save(TossLinkCode.issue(user, hash(rawCode), now.plus(TTL), purpose));
        return rawCode;
    }

    /**
     * 코드를 검증·소비한다. 통과하면 발급자 user를 돌려주고 일회용 처리한다.
     *
     * <p><b>목적이 다르면 "없는 코드"와 똑같이 처리한다</b> — 소비 지점이 자기 목적만 받아야 웹→토스 연결
     * 코드가 웹 로그인 토큰으로 승격되지 않는다(V86 주석). 거절은 {@code used_at}을 찍지 않으므로,
     * 엉뚱한 소비 지점에 들이민다고 코드가 소모되지도 않는다.
     *
     * @return 유효하면 발급자, 아니면 빈 Optional(없음·만료·이미 사용·목적 불일치를 호출자가 구분하지 못하게 동일 처리)
     */
    public Optional<User> consume(String rawCode, TossLinkCode.Purpose purpose) {
        if (rawCode == null || rawCode.isBlank()) {
            return Optional.empty();
        }
        Instant now = clock.instant();
        return repository.findByCodeHash(hash(normalize(rawCode)))
                .filter(code -> code.getPurpose() == purpose && code.isConsumableAt(now))
                .map(code -> {
                    code.markUsed(now);
                    repository.save(code);
                    return code.getUser();
                });
    }

    /**
     * 사용자가 옮겨 적은 코드를 관대하게 받아들인다 — 소문자와 <b>모든 공백</b>은 같은 코드로 본다.
     * 발급 화면이 {@code ABCD 2345}처럼 4자씩 띄워 보여줘도 보이는 대로 옮겨 적으면 통과한다.
     * 하이픈은 벗기지 않는다 — 어느 화면도 하이픈 표기를 쓰지 않으므로 받아 줄 이유가 없다.
     */
    private static String normalize(String rawCode) {
        return rawCode.replaceAll("\\s+", "").toUpperCase(Locale.ROOT);
    }

    /** 평문 코드의 SHA-256 해시(hex 소문자 64자). */
    private static String hash(String rawCode) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(rawCode.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 not available", e); // 표준 JDK에 항상 존재
        }
    }
}
