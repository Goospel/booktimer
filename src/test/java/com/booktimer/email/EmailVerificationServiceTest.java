package com.booktimer.email;

import com.booktimer.email.EmailVerificationService.VerificationResult;
import com.booktimer.user.Role;
import com.booktimer.user.User;
import com.booktimer.user.UserRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * EmailVerificationService 단위 테스트 (Mockito) — 인증 메일 발송 구성과 토큰 검증→verifyEmail 반영.
 */
@ExtendWith(MockitoExtension.class)
class EmailVerificationServiceTest {

    private static final String BASE_URL = "https://booktimer.app";

    @Mock
    private EmailTokenService tokenService;
    @Mock
    private EmailDispatcher emailDispatcher;
    @Mock
    private UserRepository userRepository;

    private EmailVerificationService service() {
        return new EmailVerificationService(tokenService, emailDispatcher, userRepository, BASE_URL);
    }

    private User user() {
        User u = User.of("reader@booktimer.com", "hash", "책벌레", "Asia/Seoul", Role.USER);
        u.assignLoginId("reader01");
        ReflectionTestUtils.setField(u, "id", 7L);
        return u;
    }

    @Test
    @DisplayName("sendVerification: VERIFICATION 토큰을 발급해 인증 링크가 담긴 메일을 사용자 이메일로 보낸다")
    void sendVerification_issuesTokenAndSendsLink() {
        User user = user();
        when(tokenService.issue(user, EmailTokenType.VERIFICATION)).thenReturn("RAWTOKEN123");

        service().sendVerification(user);

        ArgumentCaptor<String> to = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> body = ArgumentCaptor.forClass(String.class);
        verify(emailDispatcher).dispatch(to.capture(), any(), body.capture());
        assertThat(to.getValue()).isEqualTo("reader@booktimer.com");
        assertThat(body.getValue()).contains(BASE_URL + "/verify-email?token=RAWTOKEN123");
        assertThat(body.getValue()).as("REQ-08 · 로그인 안내")
                .contains("로그인 화면이 나오면 가입한 아이디로 로그인해 주세요");
    }

    @Test
    @DisplayName("sendVerification: 합성 주소(@noreply) 계정엔 토큰도 메일도 만들지 않고 거부한다 — 하드 반송 방지")
    void sendVerification_syntheticEmail_throwsAndSendsNothing() {
        User synthetic = User.of("toss-uk1" + User.SYNTHETIC_EMAIL_DOMAIN, "hash", "토스유저", "Asia/Seoul", Role.USER);

        assertThatThrownBy(() -> service().sendVerification(synthetic))
                .isInstanceOf(IllegalStateException.class);

        verify(tokenService, never()).issue(any(), any());
        verify(emailDispatcher, never()).dispatch(any(), any(), any());
    }

    @Test
    @DisplayName("verify: 유효 토큰이면 이메일을 검증 완료로 표시·저장하고 VERIFIED")
    void verify_validToken_marksVerifiedAndSaves() {
        User user = user();
        when(tokenService.owner("good", EmailTokenType.VERIFICATION)).thenReturn(Optional.of(user));
        when(tokenService.consume("good", EmailTokenType.VERIFICATION)).thenReturn(Optional.of(user));

        VerificationResult result = service().verify("good", 7L);

        assertThat(result).isEqualTo(VerificationResult.VERIFIED);
        assertThat(user.isEmailVerified()).isTrue();
        verify(userRepository).save(user);
    }

    @Test
    @DisplayName("verify: 무효/만료 토큰이면 INVALID, 아무 것도 저장하지 않는다")
    void verify_invalidToken_returnsFalseNoSave() {
        when(tokenService.owner("bad", EmailTokenType.VERIFICATION)).thenReturn(Optional.empty());

        VerificationResult result = service().verify("bad", 7L);

        assertThat(result).isEqualTo(VerificationResult.INVALID);
        verify(userRepository, never()).save(any());
    }

    @Test
    @DisplayName("REQ-09 · verify: 링크의 계정이 아니면 OTHER_ACCOUNT, 토큰을 쓰지 않고 아무 것도 저장하지 않는다")
    void verify_otherAccount_keepsToken() {
        User owner = user();
        when(tokenService.owner("good", EmailTokenType.VERIFICATION)).thenReturn(Optional.of(owner));

        VerificationResult result = service().verify("good", 8L);

        assertThat(result).isEqualTo(VerificationResult.OTHER_ACCOUNT);
        assertThat(owner.isEmailVerified()).isFalse();
        verify(tokenService, never()).consume(any(), any());
        verify(userRepository, never()).save(any());
    }
}
