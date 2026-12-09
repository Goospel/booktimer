package com.booktimer.auth;

import com.booktimer.config.TossProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.ssl.NoSuchSslBundleException;
import org.springframework.boot.ssl.SslBundles;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.util.List;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * TossLoginClient — 인가코드 → (generate-token → login-me) 2콜을 한 번에 감싸 신원만 뽑아낸다.
 *
 * <p>mTLS 자체는 단위테스트 대상이 아니다(인증서·핸드셰이크 = PR-0 샌드박스 실측 게이트). 여기서는
 * <b>요청 배선</b>(엔드포인트·바디·accessToken 헤더 전달)과 <b>실패의 401 매핑</b>을 본다 —
 * 토스 4xx를 그대로 흘리면 위조·만료 인가코드가 500으로 새어 나간다.
 */
@ExtendWith(OutputCaptureExtension.class)
class TossLoginClientTest {

    private static final String BASE = "https://apps-in-toss-api.example.test";
    private static final String TOKEN_URL = BASE + "/api-partner/v1/apps-in-toss/user/oauth2/generate-token";
    private static final String ME_URL = BASE + "/api-partner/v1/apps-in-toss/user/oauth2/login-me";

    private TossProperties properties;
    private RestClient.Builder builder;
    private MockRestServiceServer server;

    @BeforeEach
    void setUp() {
        properties = new TossProperties();
        properties.setApiBaseUrl(BASE);
        builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
    }

    private TossLoginClient client() {
        return new TossLoginClient(properties, builder.build());
    }

    @Test
    @DisplayName("인가코드 유효: generate-token → login-me 순서로 호출하고 userKey·email을 돌려준다")
    void fetchUserInfo_success() {
        server.expect(requestTo(TOKEN_URL))
                .andExpect(method(HttpMethod.POST))
                .andExpect(jsonPath("$.authorizationCode").value("code-1"))
                .andExpect(jsonPath("$.referrer").value("ref-1"))
                .andRespond(withSuccess("{\"accessToken\":\"at-1\",\"refreshToken\":\"rt-1\"}",
                        MediaType.APPLICATION_JSON));
        server.expect(requestTo(ME_URL))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header("Authorization", "Bearer at-1")) // 방금 받은 토큰이 실려야 한다
                .andRespond(withSuccess("{\"userKey\":\"uk-1\",\"email\":\"me@toss.im\"}",
                        MediaType.APPLICATION_JSON));

        TossUserInfo info = client().fetchUserInfo("code-1", "ref-1");

        assertThat(info.userKey()).isEqualTo("uk-1");
        assertThat(info.email()).isEqualTo("me@toss.im");
        server.verify();
    }

    @Test
    @DisplayName("토스 응답이 래핑돼 있어도(success/result 중첩) userKey·email을 찾아낸다")
    void fetchUserInfo_wrappedResponse() {
        server.expect(requestTo(TOKEN_URL))
                .andRespond(withSuccess("{\"resultType\":\"SUCCESS\",\"success\":{\"accessToken\":\"at-2\"}}",
                        MediaType.APPLICATION_JSON));
        server.expect(requestTo(ME_URL))
                .andRespond(withSuccess("{\"resultType\":\"SUCCESS\",\"success\":{\"userKey\":\"uk-2\"}}",
                        MediaType.APPLICATION_JSON));

        TossUserInfo info = client().fetchUserInfo("code-2", "ref-2");

        assertThat(info.userKey()).isEqualTo("uk-2");
        assertThat(info.email()).isNull(); // 이메일 동의 안 했으면 없다 — 합성 주소 폴백의 입력
    }

    @Test
    @DisplayName("토스가 4xx(만료·위조 인가코드)면 TossLoginException — 500으로 새지 않는다")
    void fetchUserInfo_tossRejects_throws() {
        server.expect(requestTo(TOKEN_URL))
                .andRespond(withStatus(org.springframework.http.HttpStatus.BAD_REQUEST));

        assertThatThrownBy(() -> client().fetchUserInfo("bad-code", "ref"))
                .isInstanceOf(TossLoginException.class);
    }

    @Test
    @DisplayName("login-me가 userKey를 안 주면 TossLoginException (신원 없는 로그인 성공 금지)")
    void fetchUserInfo_missingUserKey_throws() {
        server.expect(requestTo(TOKEN_URL))
                .andRespond(withSuccess("{\"accessToken\":\"at-3\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo(ME_URL))
                .andRespond(withSuccess("{\"email\":\"me@toss.im\"}", MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> client().fetchUserInfo("code-3", "ref"))
                .isInstanceOf(TossLoginException.class);
    }

    // ── 실패 줄(REQ-606) · 실패 자리(REQ-628) ─────────────────────────────────────────────
    // 「없음」 단언은 우리 줄(toss-auth fail)에만 건다 — 순수 단위 시험은 Logback 기본 DEBUG라 남의 줄이 섞인다.

    private static final String FAIL_LINE = "toss-auth fail";

    private static List<String> failLines(CapturedOutput output) {
        return output.getAll().lines().filter(l -> l.contains(FAIL_LINE)).toList();
    }

    @Test
    @DisplayName("REQ-606 · 토스가 4xx로 거절하면 kind · 원인 사슬 · http=를 WARN 한 줄로 남기고 인가코드는 남기지 않는다")
    void failLine_on4xx(CapturedOutput output) {
        server.expect(requestTo(TOKEN_URL)).andRespond(withStatus(HttpStatus.BAD_REQUEST)
                .body("{\"reason\":\"SECRET-BODY-REASON\"}"));

        assertThatThrownBy(() -> client().fetchUserInfo("SECRET-CODE-1", "ref"))
                .isInstanceOf(TossLoginException.class);

        assertThat(failLines(output)).singleElement().satisfies(line -> assertThat(line)
                .contains("WARN")
                .contains("toss-auth fail kind=TOKEN_CALL_FAILED errorCode=- "
                        + "cause=TossLoginException<-HttpClientErrorException$BadRequest http=400"));
        // 출력 전체에 건다 — 실패 줄에 예외 객체를 넘기면 스택트레이스로 응답 본문이 샌다(우리 줄만 보면 못 잡는다).
        assertThat(output.getAll()).doesNotContain("SECRET-CODE-1").doesNotContain("SECRET-BODY-REASON");
    }

    @Test
    @DisplayName("REQ-606 · errorCode가 객체 · 배열이어도 401 경로(TossLoginException)에 남는다 — 500으로 새지 않는다")
    void failLine_nonScalarErrorCode(CapturedOutput output) {
        for (String errorCode : List.of("{\"x\":\"SECRET-OBJ\"}", "[\"SECRET-ARR\"]")) {
            TossLoginException.Kind kind = kindOf(s -> s.expect(requestTo(TOKEN_URL)).andRespond(withSuccess(
                    "{\"resultType\":\"FAIL\",\"error\":{\"errorCode\":" + errorCode + "}}", MediaType.APPLICATION_JSON)));
            assertThat(kind).isEqualTo(TossLoginException.Kind.NO_ACCESS_TOKEN);
        }
        assertThat(failLines(output)).hasSize(2).allSatisfy(line -> assertThat(line).contains("errorCode=- "));
        assertThat(output.getAll()).doesNotContain("SECRET-OBJ").doesNotContain("SECRET-ARR");
    }

    @Test
    @DisplayName("REQ-606 · errorCode는 40자까지만 남기고, userKey가 없을 때의 errorCode도 남긴다")
    void failLine_errorCodeLengthAndNoUserKey(CapturedOutput output) {
        String code40 = "A".repeat(40);
        kindOf(s -> s.expect(requestTo(TOKEN_URL)).andRespond(withSuccess(
                "{\"error\":{\"errorCode\":\"" + code40 + "A\"}}", MediaType.APPLICATION_JSON)));
        kindOf(s -> s.expect(requestTo(TOKEN_URL)).andRespond(withSuccess(
                "{\"error\":{\"errorCode\":\"" + code40 + "\"}}", MediaType.APPLICATION_JSON)));
        kindOf(s -> {
            s.expect(requestTo(TOKEN_URL)).andRespond(withSuccess("{\"accessToken\":\"at\"}", MediaType.APPLICATION_JSON));
            s.expect(requestTo(ME_URL)).andRespond(withSuccess(
                    "{\"error\":{\"errorCode\":\"ME_DENIED\"}}", MediaType.APPLICATION_JSON));
        });

        assertThat(failLines(output)).satisfiesExactly(
                line -> assertThat(line).contains("kind=NO_ACCESS_TOKEN errorCode=? "),
                line -> assertThat(line).contains("kind=NO_ACCESS_TOKEN errorCode=" + code40 + " "),
                line -> assertThat(line).contains("kind=NO_USER_KEY errorCode=ME_DENIED "));
    }

    @Test
    @DisplayName("REQ-606 · 2xx resultType=FAIL이면 errorCode만 남기고 reason · 메시지는 남기지 않는다")
    void failLine_on2xxFail(CapturedOutput output) {
        server.expect(requestTo(TOKEN_URL)).andRespond(withSuccess(
                "{\"resultType\":\"FAIL\",\"error\":{\"errorCode\":\"INVALID_GRANT\",\"reason\":\"SECRET-REASON a@b.com\"}}",
                MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> client().fetchUserInfo("code", "ref")).isInstanceOf(TossLoginException.class);

        assertThat(failLines(output)).singleElement().satisfies(line -> assertThat(line)
                .contains("toss-auth fail kind=NO_ACCESS_TOKEN errorCode=INVALID_GRANT cause=TossLoginException")
                .doesNotContain("SECRET-REASON")
                .doesNotContain("a@b.com")
                .doesNotContain("accessToken이 없다"));
    }

    @Test
    @DisplayName("REQ-606 · errorCode가 안전 문자 밖이면 ?로 가린다")
    void failLine_masksUnsafeErrorCode(CapturedOutput output) {
        server.expect(requestTo(TOKEN_URL)).andRespond(withSuccess(
                "{\"resultType\":\"FAIL\",\"error\":{\"errorCode\":\"a b<x>\"}}", MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> client().fetchUserInfo("code", "ref")).isInstanceOf(TossLoginException.class);

        assertThat(failLines(output)).singleElement().satisfies(line -> assertThat(line)
                .contains("kind=NO_ACCESS_TOKEN errorCode=? ")
                .doesNotContain("a b<x>"));
    }

    @Test
    @DisplayName("REQ-606 · 성공하면 실패 줄을 남기지 않는다(회귀 가드)")
    void noFailLine_onSuccess(CapturedOutput output) {
        server.expect(requestTo(TOKEN_URL))
                .andRespond(withSuccess("{\"accessToken\":\"at-9\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo(ME_URL))
                .andRespond(withSuccess("{\"userKey\":\"uk-9\"}", MediaType.APPLICATION_JSON));

        assertThat(client().fetchUserInfo("code", "ref").userKey()).isEqualTo("uk-9");
        assertThat(failLines(output)).isEmpty();
    }

    /** 새 서버를 묶어 시나리오를 돌리고 던진 예외의 kind를 돌려준다(한 시험 안에서 여러 자리를 맞대려고). */
    private TossLoginException.Kind kindOf(Consumer<MockRestServiceServer> script) {
        RestClient.Builder b = RestClient.builder();
        MockRestServiceServer s = MockRestServiceServer.bindTo(b).build();
        script.accept(s);
        TossLoginClient c = new TossLoginClient(properties, b.build());
        Throwable thrown = catchThrowable(() -> c.fetchUserInfo("code", "ref"));
        assertThat(thrown).isInstanceOf(TossLoginException.class);
        return ((TossLoginException) thrown).kind();
    }

    @Test
    @DisplayName("REQ-628 · 실패 자리마다 Kind가 다르다")
    void kindPerFailurePoint() {
        assertThat(kindOf(s -> s.expect(requestTo(TOKEN_URL)).andRespond(withStatus(HttpStatus.BAD_REQUEST))))
                .isEqualTo(TossLoginException.Kind.TOKEN_CALL_FAILED);
        assertThat(kindOf(s -> s.expect(requestTo(TOKEN_URL))
                .andRespond(withSuccess("{\"refreshToken\":\"rt\"}", MediaType.APPLICATION_JSON))))
                .isEqualTo(TossLoginException.Kind.NO_ACCESS_TOKEN);
        assertThat(kindOf(s -> {
            s.expect(requestTo(TOKEN_URL)).andRespond(withSuccess("{\"accessToken\":\"at\"}", MediaType.APPLICATION_JSON));
            s.expect(requestTo(ME_URL)).andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR));
        })).isEqualTo(TossLoginException.Kind.ME_CALL_FAILED);
        assertThat(kindOf(s -> {
            s.expect(requestTo(TOKEN_URL)).andRespond(withSuccess("{\"accessToken\":\"at\"}", MediaType.APPLICATION_JSON));
            s.expect(requestTo(ME_URL)).andRespond(withSuccess("{\"email\":\"me@toss.im\"}", MediaType.APPLICATION_JSON));
        })).isEqualTo(TossLoginException.Kind.NO_USER_KEY);
        assertThat(kindOf(s -> s.expect(requestTo(TOKEN_URL)).andRespond(withSuccess("", MediaType.APPLICATION_JSON))))
                .isEqualTo(TossLoginException.Kind.EMPTY_BODY);
    }

    @Test
    @DisplayName("REQ-628 · SSL 번들이 없으면 TLS_BUNDLE")
    void tlsBundleMissing() {
        SslBundles bundles = mock(SslBundles.class);
        when(bundles.getBundle("toss")).thenThrow(new NoSuchSslBundleException("toss", "no bundle"));

        Throwable thrown = catchThrowable(() -> new TossLoginClient(properties, bundles).fetchUserInfo("code", "ref"));

        assertThat(thrown).isInstanceOf(TossLoginException.class);
        assertThat(((TossLoginException) thrown).kind()).isEqualTo(TossLoginException.Kind.TLS_BUNDLE);
    }
}
