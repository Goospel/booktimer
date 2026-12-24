package com.booktimer.testsupport;

import com.booktimer.security.BookTimerOidcUserService;
import jakarta.servlet.http.Cookie;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.oauth2.client.endpoint.OAuth2AccessTokenResponseClient;
import org.springframework.security.oauth2.client.endpoint.OAuth2AuthorizationCodeGrantRequest;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.core.OAuth2AccessToken;
import org.springframework.security.oauth2.core.endpoint.OAuth2AccessTokenResponse;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoderFactory;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/**
 * 가짜 구글 — 인가 요청부터 콜백까지 실제 필터와 세션으로 도는 웹 구글 로그인 왕복(구글과의 통신만 바꾼다).
 *
 * <p>인스턴스 하나가 브라우저 하나다: 응답이 준 세션 쿠키를 들고 다음 요청에 싣는다. 콜백의 {@code code}에
 * 「sub|이메일|nonce」를 실어 보내면 {@link Config}의 두 빈이 그대로 ID 토큰으로 읽는다 — 시험 사이에 공유하는 상태가 없다.
 */
public final class FakeGoogle {

    private final MockMvc mockMvc;
    private Cookie session;

    public FakeGoogle(MockMvc mockMvc) {
        this.mockMvc = mockMvc;
    }

    /** 이 브라우저의 세션 쿠키로 요청하고, 새 쿠키가 오면 갈아 끼운다. */
    public ResultActions send(MockHttpServletRequestBuilder request) throws Exception {
        if (session != null) {
            request.cookie(session);
        }
        ResultActions result = mockMvc.perform(request);
        Cookie renewed = result.andReturn().getResponse().getCookie("SESSION");
        if (renewed != null) {
            session = renewed.getMaxAge() == 0 ? null : renewed;
        }
        return result;
    }

    /** 구글 로그인 한 번 — 로그인 화면의 단추부터 콜백 응답까지. */
    public ResultActions login(String sub, String email) throws Exception {
        return loginFrom("/oauth2/authorization/google", sub, email);
    }

    /** {@code authorizationPath}(우리 서버의 인가 요청 주소)에서 시작하는 구글 로그인 한 번. */
    public ResultActions loginFrom(String authorizationPath, String sub, String email) throws Exception {
        MockHttpServletResponse toGoogle = send(get(authorizationPath)).andReturn().getResponse();
        assertThat(toGoogle.getRedirectedUrl()).startsWith("https://accounts.google.com/");
        Map<String, String> query = UriComponentsBuilder.fromUriString(toGoogle.getRedirectedUrl()).build()
                .getQueryParams().toSingleValueMap();
        return send(get("/login/oauth2/code/google")
                .param("state", URLDecoder.decode(query.get("state"), StandardCharsets.UTF_8))
                .param("code", sub + "|" + email + "|" + query.get("nonce")));
    }

    @TestConfiguration
    public static class Config {

        /** userinfo는 부르지 않는다(네트워크 0) — 이메일 · 이름은 가짜 ID 토큰에 다 들어 있다. */
        @Autowired
        void noUserInfoRequest(BookTimerOidcUserService oidcUserService) {
            oidcUserService.setRetrieveUserInfo(request -> false);
        }

        @Bean
        OAuth2AccessTokenResponseClient<OAuth2AuthorizationCodeGrantRequest> fakeGoogleTokens() {
            return request -> OAuth2AccessTokenResponse.withToken("fake-access-token")
                    .tokenType(OAuth2AccessToken.TokenType.BEARER)
                    .expiresIn(3600)
                    .additionalParameters(Map.of("id_token",
                            request.getAuthorizationExchange().getAuthorizationResponse().getCode()))
                    .build();
        }

        @Bean
        JwtDecoderFactory<ClientRegistration> fakeGoogleIdTokens() {
            return registration -> token -> {
                String[] parts = token.split("\\|");
                Instant now = Instant.now();
                return Jwt.withTokenValue(token)
                        .header("alg", "RS256")
                        .issuer("https://accounts.google.com")
                        .audience(List.of(registration.getClientId()))
                        .subject(parts[0])
                        .claim("email", parts[1])
                        .claim("email_verified", true)
                        .claim("name", "구글이름")
                        .claim("nonce", parts[2])
                        .issuedAt(now)
                        .expiresAt(now.plusSeconds(3600))
                        .build();
            };
        }
    }
}
