#!/usr/bin/env bash
# Caddyfile 로그 가림 회귀 테스트 (REQ-620 · 621 · 660 · 661).
#
# 지키는 불변식: 접근 로그 줄에 이메일 링크 토큰 · OAuth code/state 쿼리 값과 같은 출처 Referer(토큰 URL을
# 그대로 싣는다)가 남지 않는다. Authorization은 Caddy 기본 가림이 계속 먹고, 다른 쿼리 · 헤더는 남는다.
# 클라이언트가 보낸 X-Request-Id 값은 남지 않고, 상류 응답의 X-Request-Id는 남는다(REQ-621).
# 기본 로거로 가는 줄 — Caddy가 낸 5xx 오류 줄(http.log.error.log0)과 응답 중단 줄(http.handlers.reverse_proxy) —
# 에도 같은 값이 남지 않는다. 오류 문구(진단)는 남고, 한 요청에 한 줄씩이다(REQ-660 · 661).
# 문법만 보는 검사로는 「필터가 실제로 그 값을 지우는가」를 못 본다 — 운영 log 블록을 그대로 실 Caddy에 심어 줄을 읽는다.
#
# 실행: 레포 루트에서 `bash deploy/tests/test-caddy-log.sh` (Docker 필요)

CADDYFILE="deploy/caddy/Caddyfile"
IMG="caddy:2-alpine"
NET="bt-logtest-net"
UP="bt-logtest-upstream"
PROXY="bt-logtest-proxy"
FAILED=0
CHECKS=0

cleanup() {
    docker rm -f "$UP" "$PROXY" >/dev/null 2>&1
    docker network rm "$NET" >/dev/null 2>&1
}
trap cleanup EXIT

assert_has() {   # $1=label $2=haystack $3=needle
    CHECKS=$((CHECKS + 1))
    if printf '%s' "$2" | grep -qF -- "$3"; then echo "PASS: $1 — '$3' 있음"; else echo "FAIL: $1 — '$3' 없음"; FAILED=1; fi
}
assert_not() {   # $1=label $2=haystack $3=needle
    CHECKS=$((CHECKS + 1))
    if printf '%s' "$2" | grep -qF -- "$3"; then echo "FAIL: $1 — '$3'가 로그에 남았다"; FAILED=1; else echo "PASS: $1 — '$3' 없음"; fi
}
assert_lines() { # $1=label $2=haystack(여러 줄) $3=기대 줄 수
    CHECKS=$((CHECKS + 1))
    local n; n="$(printf '%s' "$2" | grep -c .)"
    if [ "$n" = "$3" ]; then echo "PASS: $1 — ${n}줄"; else echo "FAIL: $1 — ${n}줄(기대 $3)"; FAILED=1; fi
}

[ -f "$CADDYFILE" ] || { echo "FAIL: $CADDYFILE 없음 — 레포 루트에서 실행할 것"; exit 1; }

# 운영 파일을 통째로 validate — 아래는 조각을 뽑아 다시 붙이므로 「스니펫이 import보다 앞」 같은 순서 오류와
# 뽑는 블록 밖의 오타를 못 본다(그대로 머지되면 배포 2.5 validate에서 모든 배포가 멈춘다). stdin으로 넣어 경로 변환을 피한다.
VALIDATE_OUT="$(docker run --rm -i "$IMG" sh -c 'cat > /tmp/Caddyfile && caddy validate --config /tmp/Caddyfile --adapter caddyfile' < "$CADDYFILE" 2>&1)" \
    || { echo "FAIL: 운영 Caddyfile validate 실패"; printf '%s\n' "$VALIDATE_OUT" | tail -3; exit 1; }

# 운영 사이트의 log 블록을 **그대로** 뽑는다(한 탭 들여쓴 `log {`부터 한 탭 `}`까지).
# 뽑기가 비거나 필터가 없으면 바로 실패 — 뽑기 고장이 「가림 통과」로 둔갑하지 않게.
LOG_BLOCK="$(awk '/^\tlog [{]/{f=1} f{print} f&&/^\t[}]/{exit}' "$CADDYFILE")"
echo "운영 Caddyfile에서 뽑은 log 블록:"
printf '%s\n' "${LOG_BLOCK:-  (없음)}"
echo
[ -n "$LOG_BLOCK" ] || { echo "FAIL: log 블록을 뽑지 못했다"; exit 1; }
printf '%s' "$LOG_BLOCK" | grep -q 'format filter' || { echo "FAIL: log 블록에 format filter가 없다 — 쿼리 토큰 · Referer가 그대로 남는다"; exit 1; }

# 스니펫 정의와 전역 옵션 블록 안쪽도 **그대로** 뽑는다 — 기본 로거 가림(`log default`)과 그 규칙이 거기 있다.
# 없으면 빈 값이다. 일찍 끝내지 않는다 — 그때 아래 오류 · 응답 중단 줄 단언이 「값이 남았다」로 빨갛다.
SNIPPETS="$(awk '/^[(][^)]*[)] [{]$/{f=1} f{print} f&&/^[}]$/{f=0}' "$CADDYFILE")"
GLOBAL="$(awk '/^[{]$/{f=1; next} f&&/^[}]$/{exit} f{print}' "$CADDYFILE")"
echo "운영 Caddyfile에서 뽑은 스니펫 · 전역 옵션:"
printf '%s\n' "${SNIPPETS:-  (스니펫 없음)}" "${GLOBAL:-  (전역 옵션 없음)}"
echo

cleanup
docker network create "$NET" >/dev/null || { echo "FAIL: docker network 생성 실패"; exit 1; }

# /big = 64MB — 클라이언트가 100바이트만 읽고 끊으면 프록시가 쓰는 중에 끊겨 응답 중단 줄이 찍힌다(소켓 버퍼보다 훨씬 크게).
UP_CFG='{
	auto_https off
}
:80 {
	header X-Request-Id rid-test-1234
	handle /big* {
		root * /srv
		file_server
	}
	handle {
		respond "ok" 200
	}
}'

# /__dead/ = 아무도 듣지 않는 포트 — Caddy가 스스로 502를 내고 기본 로거에 오류 줄을 쓴다
# (운영에서는 두 상류가 다 죽었을 때 503 「no upstreams available」 — 같은 로거 · 같은 request 꼴, 2026-12-13 실측).
PROXY_CFG="${SNIPPETS}
{
	auto_https off
${GLOBAL}
}
:80 {
	@dead path /__dead/*
	reverse_proxy @dead ${UP}:81
	reverse_proxy ${UP}:80
${LOG_BLOCK}
}"

BOOT='printf "%s" "$CFG" > /etc/caddy/Caddyfile && caddy run --config /etc/caddy/Caddyfile --adapter caddyfile'
docker run -d --name "$UP"    --network "$NET" -e CFG="$UP_CFG"    "$IMG" sh -c "dd if=/dev/zero of=/srv/big bs=1M count=64 2>/dev/null && $BOOT" >/dev/null
docker run -d --name "$PROXY" --network "$NET" -e CFG="$PROXY_CFG" "$IMG" sh -c "$BOOT" >/dev/null

URL="http://${PROXY}/password/reset?token=SECRET-TOK-123&code=SECRET-CODE-321&state=SECRET-STATE-654&keep=visible-1"
probe() {
    docker run --rm --network "$NET" "$IMG" sh -c \
        "wget -q -O - \
           --header='Referer: https://booktimer.app/password/reset?token=SECRET-REF-456' \
           --header='Authorization: Bearer SECRET-AUTH-789' \
           --header='X-Probe: visible-hdr' \
           --header='X-Request-Id: SECRET-FORGED' \
           '${URL}' 2>/dev/null"
}

# 기동 대기 — 고정 sleep 대신 실제 응답을 폴링한다.
OUT=""
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    OUT="$(probe)"
    [ "$OUT" = "ok" ] && break
    OUT=""
done
if [ "$OUT" != "ok" ]; then
    echo "FAIL: 프록시가 응답하지 않음 — log 블록 문법 오류일 수 있다"
    docker logs "$PROXY" 2>&1 | tail -10
    exit 1
fi

# 접근 줄이 찍힐 때까지 최대 10초. keep=visible-1(남아야 하는 값)로 우리 요청의 줄을 고른다.
LINE=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
    LINE="$(docker logs "$PROXY" 2>&1 | grep -F 'keep=visible-1' | tail -1)"
    [ -n "$LINE" ] && break
    sleep 1
done
if [ -z "$LINE" ]; then
    echo "FAIL: 접근 로그에 우리 요청 줄이 없다(keep=visible-1 — 쿼리가 통째로 지워졌거나 로그가 꺼졌다)"
    docker logs "$PROXY" 2>&1 | tail -10
    exit 1
fi

# PR-I(IP · UA 가림)의 픽스처가 이 꼴을 쓴다 — 실 Caddy가 찍은 줄을 그대로 남긴다.
echo "실 Caddy 접근 줄:"
echo "  $LINE"
echo

# 단언은 순서에 기대지 않는다 — query 필터가 쿼리를 다시 인코딩 · 정렬할 수 있다.
T1="REQ-620 · 쿼리 토큰 셋이 REDACTED"
# 키마다 본다 — 그냥 「REDACTED」는 Authorization 기본 가림으로도 맞는다.
assert_has "$T1" "$LINE" "token=REDACTED"
assert_has "$T1" "$LINE" "code=REDACTED"
assert_has "$T1" "$LINE" "state=REDACTED"
assert_not "$T1" "$LINE" "SECRET-TOK-123"
assert_not "$T1" "$LINE" "SECRET-CODE-321"
assert_not "$T1" "$LINE" "SECRET-STATE-654"
T2="REQ-620 · Referer와 Authorization 값이 없다"
assert_has "$T2" "$LINE" "Authorization"   # 헤더가 줄에 실린다 — 값이 없는 게 헤더 유실 때문이 아니다
assert_not "$T2" "$LINE" "SECRET-REF-456"
assert_not "$T2" "$LINE" "SECRET-AUTH-789"
T3="REQ-620 · 다른 쿼리와 헤더는 남는다(양성 대조)"
assert_has "$T3" "$LINE" "keep=visible-1"
assert_has "$T3" "$LINE" "visible-hdr"
T4="REQ-621 · 상류 응답의 X-Request-Id는 줄에 남는다(양성 대조 — 요청 ID로 접근 줄을 찾는 길)"
assert_has "$T4" "$LINE" "rid-test-1234"
T5="REQ-621 · 클라이언트가 보낸 X-Request-Id 요청 헤더 값은 줄에 없다(위조 ID가 grep에 섞이지 않게)"
assert_not "$T5" "$LINE" "SECRET-FORGED"

# ── 기본 로거로 가는 줄(REQ-660 · 661) ──
# Caddy가 낸 502: 오류 줄(http.log.error.log0). Cookie도 실어 Caddy 기본 가림(REDACTED)을 같이 본다(떠다니는 태그).
docker run --rm --network "$NET" "$IMG" sh -c \
    "wget -q -O /dev/null \
       --header='Referer: https://booktimer.app/login?token=SECRET-REF-502' \
       --header='Authorization: Bearer SECRET-AUTH-502' \
       --header='Cookie: SESSION=SECRET-COOKIE-502' \
       --header='X-Request-Id: SECRET-FORGED-502' \
       'http://${PROXY}/__dead/x?token=SECRET-TOK-502&code=SECRET-CODE-502&state=SECRET-STATE-502&keep=visible-502' 2>/dev/null"
# 큰 응답을 100바이트만 읽고 끊는다: 응답 중단 줄(http.handlers.reverse_proxy WARN) — 상류에 보낸 요청(쿼리 · 헤더)을 싣는다.
# Authorization · Cookie도 싣는다 — 앱 API의 Bearer 토큰이 지나는 길이라 Caddy 기본 가림을 여기서도 본다.
docker run --rm --network "$NET" "$IMG" sh -c \
    "wget -q -O - \
       --header='Referer: https://booktimer.app/login?token=SECRET-REF-ABT' \
       --header='Authorization: Bearer SECRET-AUTH-ABT' \
       --header='Cookie: SESSION=SECRET-COOKIE-ABT' \
       --header='X-Request-Id: SECRET-FORGED-ABT' \
       'http://${PROXY}/big?token=SECRET-TOK-ABT&keep=visible-abt' 2>/dev/null | head -c 100 >/dev/null"

# 두 줄이 찍힐 때까지 최대 10초. 남아야 하는 쿼리(keep=…)로 고른다 — 가려도 가리지 않아도 남는 값이다.
ALL=""; ERRS=""; ABTS=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
    ALL="$(docker logs "$PROXY" 2>&1)"
    ERRS="$(printf '%s\n' "$ALL" | grep -F 'http.log.error' | grep -F 'keep=visible-502')"
    ABTS="$(printf '%s\n' "$ALL" | grep -F 'aborting with incomplete response' | grep -F 'keep=visible-abt')"
    [ -n "$ERRS" ] && [ -n "$ABTS" ] && break
    sleep 1
done

T6="REQ-660 · Caddy가 낸 502 오류 줄은 한 요청에 한 줄 남고 오류 문구도 남는다(양성 대조 — 진단은 그대로)"
assert_lines "$T6" "$ERRS" 1
assert_has   "$T6" "$ERRS" "connection refused"
assert_lines "$T6 · 그 요청의 접근 줄도 한 줄" "$(printf '%s\n' "$ALL" | grep -F 'http.log.access' | grep -F 'keep=visible-502')" 1
T7="REQ-660 · 오류 줄을 포함해 로그 어디에도 그 요청의 쿼리 토큰 셋 · Referer · 클라이언트가 보낸 X-Request-Id 값이 없다"
for v in SECRET-TOK-502 SECRET-CODE-502 SECRET-STATE-502 SECRET-REF-502 SECRET-FORGED-502; do assert_not "$T7" "$ALL" "$v"; done
T8="REQ-660 · Authorization · Cookie 값은 오류 줄에서도 Caddy 기본 가림(떠다니는 태그 회귀 가드)"
assert_not "$T8" "$ALL" "SECRET-AUTH-502"
assert_not "$T8" "$ALL" "SECRET-COOKIE-502"
T9="REQ-661 · 응답 중단 줄은 한 요청에 한 줄 남는다(양성 대조 — 기본 로거의 다른 http 줄)"
assert_lines "$T9" "$ABTS" 1
T10="REQ-661 · 로그 어디에도 응답 중단 요청의 쿼리 토큰 · Referer · 클라이언트가 보낸 X-Request-Id 값이 없다"
for v in SECRET-TOK-ABT SECRET-REF-ABT SECRET-FORGED-ABT; do assert_not "$T10" "$ALL" "$v"; done
T11="REQ-661 · 응답 중단 줄의 Authorization · Cookie 값도 Caddy 기본 가림(떠다니는 태그 회귀 가드 — 앱 API Bearer 토큰)"
assert_not "$T11" "$ALL" "SECRET-AUTH-ABT"
assert_not "$T11" "$ALL" "SECRET-COOKIE-ABT"

echo
if [ "$FAILED" = 0 ]; then echo "ok — caddy log redaction (${CHECKS} checks)"; else echo "SOME FAILED"; fi
exit "$FAILED"
