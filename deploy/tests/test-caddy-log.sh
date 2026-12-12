#!/usr/bin/env bash
# Caddyfile 접근 로그 가림 회귀 테스트 (REQ-620).
#
# 지키는 불변식: 접근 로그 줄에 이메일 링크 토큰 · OAuth code/state 쿼리 값과 같은 출처 Referer(토큰 URL을
# 그대로 싣는다)가 남지 않는다. Authorization은 Caddy 기본 가림이 계속 먹고, 다른 쿼리 · 헤더는 남는다.
# 클라이언트가 보낸 X-Request-Id 값은 남지 않고, 상류 응답의 X-Request-Id는 남는다(REQ-621).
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

[ -f "$CADDYFILE" ] || { echo "FAIL: $CADDYFILE 없음 — 레포 루트에서 실행할 것"; exit 1; }

# 운영 사이트의 log 블록을 **그대로** 뽑는다(한 탭 들여쓴 `log {`부터 한 탭 `}`까지).
# 뽑기가 비거나 필터가 없으면 바로 실패 — 뽑기 고장이 「가림 통과」로 둔갑하지 않게.
LOG_BLOCK="$(awk '/^\tlog [{]/{f=1} f{print} f&&/^\t[}]/{exit}' "$CADDYFILE")"
echo "운영 Caddyfile에서 뽑은 log 블록:"
printf '%s\n' "${LOG_BLOCK:-  (없음)}"
echo
[ -n "$LOG_BLOCK" ] || { echo "FAIL: log 블록을 뽑지 못했다"; exit 1; }
printf '%s' "$LOG_BLOCK" | grep -q 'format filter' || { echo "FAIL: log 블록에 format filter가 없다 — 쿼리 토큰 · Referer가 그대로 남는다"; exit 1; }

cleanup
docker network create "$NET" >/dev/null || { echo "FAIL: docker network 생성 실패"; exit 1; }

UP_CFG='{
	auto_https off
}
:80 {
	header X-Request-Id rid-test-1234
	respond "ok" 200
}'

PROXY_CFG="{
	auto_https off
}
:80 {
	reverse_proxy ${UP}:80
${LOG_BLOCK}
}"

BOOT='printf "%s" "$CFG" > /etc/caddy/Caddyfile && caddy run --config /etc/caddy/Caddyfile --adapter caddyfile'
docker run -d --name "$UP"    --network "$NET" -e CFG="$UP_CFG"    "$IMG" sh -c "$BOOT" >/dev/null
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

echo
if [ "$FAILED" = 0 ]; then echo "ok — caddy access log redaction (${CHECKS} checks)"; else echo "SOME FAILED"; fi
exit "$FAILED"
