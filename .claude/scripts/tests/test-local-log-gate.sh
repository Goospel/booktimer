#!/usr/bin/env bash
# Contract test for local-log-gate.sh (REQ-625 · REQ-626 — 로그·관측성 1차 PR-A).
# 실 서버·실 netstat을 부르지 않는다 — 가짜 netstat(줄마다 CR)을 PATH 앞에 두고, 로그는 Boot 파일 패턴 꼴 + CRLF로 만든다.
#
# 이 테스트가 겨누는 distinct 실패:
#   1) 확인 구간 밖(표시 앞) WARN을 세거나, 메시지 안 「WARN」 낱말을 레벨로 착각한다(가짜 빨강).
#   2) 표시 뒤 WARN·ERROR 줄을 놓친다(가짜 초록 — 게이트가 의식이 된다).
#   3) 파일이 회전돼(10MB로 짧아지거나, 날짜가 바뀌어 새 파일이 표시보다 길어도) tail이 엉뚱한 구간을 보고 통과시킨다.
#   4) 판정 불가(파일·표시 없음, 포트에 서버 없음, 다른 워크트리 서버 — mark와 check 둘 다)를 exit 0으로 내보낸다 — 공허한 통과.
#   4-1) NUL 바이트가 든 WARN 줄을 grep이 「바이너리」로 보고 놓친다.
#   5) netstat 출력의 CR이 PID에 붙어 자기 서버를 「남의 서버」로 오판한다.
#   6) 끝자리가 같은 다른 포트(18080)·UDP·ESTABLISHED 줄을 그 포트의 리스너로 잡는다.
#   7) 모르는 인자를 조용히 통과시킨다.
# 끝 줄 `ok — local-log-gate contract (N checks)`는 모든 단언이 통과했을 때만 찍힌다.

S="$(cd "$(dirname "$0")/.." && pwd)/local-log-gate.sh"
FAILED=0
CHECKS=0
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin"
LOG="$TMP/app.log"

# 가짜 netstat — $TMP/netstat.txt를 그대로 낸다(내용은 아래 listen()이 CRLF로 쓴다).
printf '#!/usr/bin/env bash\ncat "%s/netstat.txt"\n' "$TMP" > "$TMP/bin/netstat"
chmod +x "$TMP/bin/netstat"

listen() {  # $1=PID $2=포트 — 그 포트를 LISTENING 하는 netstat 표(IPv4 · IPv6) + 헷갈리게 하는 줄들
    {
        printf '\r\n활성 연결\r\n\r\n'
        printf '  Proto  Local Address          Foreign Address        State           PID\r\n'
        printf '  UDP    0.0.0.0:%s           *:*                                    7777\r\n' "$2"
        printf '  TCP    127.0.0.1:%s         127.0.0.1:55555        ESTABLISHED     8888\r\n' "$2"
        printf '  TCP    0.0.0.0:%s           0.0.0.0:0              LISTENING       %s\r\n' "$2" "$1"
        printf '  TCP    [::]:%s              [::]:0                 LISTENING       %s\r\n' "$2" "$1"
    } > "$TMP/netstat.txt"
}
no_listener() {  # 8080 리스너 없음 — 8080으로 나가는 연결 줄 하나만
    printf '  Proto  Local Address          Foreign Address        State           PID\r\n  TCP    127.0.0.1:55555        127.0.0.1:8080         ESTABLISHED     8888\r\n' > "$TMP/netstat.txt"
}
line() {  # $1=레벨(%5p 폭) $2=PID $3=메시지 — Boot 기본 파일 패턴 꼴 + CRLF로 덧붙인다
    printf '2026-12-09T10:00:00.000+09:00 %5s %s --- [booktimer] [main] c.b.SomeLogger                         : %s\r\n' "$1" "$2" "$3" >> "$LOG"
}
fresh() { rm -f "$LOG" "$LOG.gate-mark"; }

run() {  # $@ = 인자 ; echoes "<exit>\n<output>" (stderr 포함)
    local out rc
    out="$(PATH="$TMP/bin:$PATH" LOCAL_LOG_FILE="$LOG" bash "$S" "$@" 2>&1)"; rc=$?
    printf '%s\n' "$rc"
    printf '%s' "$out"
}
assert_exit() {  # $1=label $2=got $3=want
    CHECKS=$((CHECKS + 1))
    if [ "$2" = "$3" ]; then echo "PASS: $1 (exit $2)"; else echo "FAIL: $1 exit=$2 want=$3"; FAILED=1; fi
}
assert_has() {   # $1=label $2=haystack $3=needle
    CHECKS=$((CHECKS + 1))
    if printf '%s' "$2" | grep -qF -- "$3"; then echo "PASS: $1"; else echo "FAIL: $1 — missing '$3'"; FAILED=1; fi
}
assert_not() {   # $1=label $2=haystack $3=needle
    CHECKS=$((CHECKS + 1))
    if printf '%s' "$2" | grep -qF -- "$3"; then echo "FAIL: $1 — unexpected '$3'"; FAILED=1; else echo "PASS: $1"; fi
}

# ── REQ-625 · 표시 뒤 WARN·ERROR가 없으면 exit 0과 ok 줄 ─────────────────────
T="REQ-625 · 표시 뒤 WARN·ERROR가 없으면 exit 0과 ok 줄"
fresh; listen 4242 8080
line INFO 4242 "Started BooktimerApplication in 9.1 seconds"
r="$(run mark)"; assert_exit "$T — mark" "${r%%$'\n'*}" "0"; assert_has "$T — mark 줄" "$r" "mark 1"
line INFO 4242 "GET /books ok"
r="$(run check)"; assert_exit "$T" "${r%%$'\n'*}" "0"
assert_has "$T — ok 줄" "$r" "ok — 구간 1줄 · WARN·ERROR 0줄"

# ── REQ-625 · 표시 뒤 WARN 줄이 생기면 exit 1과 그 줄을 낸다 ────────────────
T="REQ-625 · 표시 뒤 WARN 줄이 생기면 exit 1과 그 줄을 낸다"
line WARN 4242 "claude-key-probe DOWN"
line ERROR 4242 "Servlet.service() threw exception"
line INFO 4242 "after"
r="$(run check)"; assert_exit "$T" "${r%%$'\n'*}" "1"
assert_has "$T — WARN 줄" "$r" "claude-key-probe DOWN"
assert_has "$T — ERROR 줄" "$r" "Servlet.service() threw exception"
assert_not "$T — INFO 줄은 내지 않는다" "$r" "GET /books ok"

# ── REQ-625 · 표시 앞 WARN과 메시지 안 「WARN」 낱말은 세지 않는다 ─────────
T="REQ-625 · 표시 앞 WARN과 메시지 안 「WARN」 낱말은 세지 않는다"
fresh; listen 4242 8080
line WARN 4242 "before-mark warning"
r="$(run mark)"; assert_exit "$T — mark" "${r%%$'\n'*}" "0"
line INFO 4242 "threshold WARN level ok, ERROR budget 3 --- unused"
r="$(run check)"; assert_exit "$T" "${r%%$'\n'*}" "0"
assert_has "$T — ok 구간 1줄" "$r" "ok — 구간 1줄"
assert_not "$T — 표시 앞 줄은 내지 않는다" "$r" "before-mark warning"

# ── REQ-625 · 파일이 회전돼 표시보다 짧으면 알리고 전체를 본다 ─────────────
T="REQ-625 · 파일이 회전돼 표시보다 짧으면 알리고 전체를 본다"
fresh; listen 4242 8080
for i in 1 2 3 4 5; do line INFO 4242 "warmup $i"; done
r="$(run mark)"; assert_exit "$T — mark" "${r%%$'\n'*}" "0"; assert_has "$T — mark 5" "$r" "mark 5"
rm -f "$LOG"
line ERROR 4242 "after-rotation failure"
r="$(run check)"; assert_exit "$T" "${r%%$'\n'*}" "1"
assert_has "$T — 회전 알림" "$r" "회전"
assert_has "$T — 회전 뒤 ERROR 줄" "$r" "after-rotation failure"

# ── REQ-626 · 판정 불가(exit 3) ───────────────────────────────────────────────
T="REQ-626 · 로그 파일이 없으면 판정 불가 exit 3"
fresh; listen 4242 8080
r="$(run mark)"; assert_exit "$T — mark" "${r%%$'\n'*}" "3"; assert_has "$T — mark 문구" "$r" "판정 불가"
r="$(run check)"; assert_exit "$T — check" "${r%%$'\n'*}" "3"; assert_has "$T — check 문구" "$r" "판정 불가"

T="REQ-626 · 표시 없이 check면 exit 3"
fresh; listen 4242 8080
line WARN 4242 "unmarked warning"
r="$(run check)"; assert_exit "$T" "${r%%$'\n'*}" "3"; assert_has "$T — 문구" "$r" "판정 불가"

T="REQ-626 · 포트에 리스너가 없으면 exit 3"
fresh; no_listener
line INFO 4242 "old server line"
r="$(run mark)"; assert_exit "$T" "${r%%$'\n'*}" "3"; assert_has "$T — 문구" "$r" "판정 불가"
assert_has "$T — 이유" "$r" "떠 있는 서버가 없다"

T="REQ-626 · 리스너 PID의 줄이 파일에 없으면 exit 3"
fresh; listen 5151 8080
line INFO 4242 "other worktree server line"
r="$(run mark)"; assert_exit "$T" "${r%%$'\n'*}" "3"; assert_has "$T — 문구" "$r" "판정 불가"
assert_has "$T — 이유" "$r" "PID 5151"

T="REQ-626 · 끝자리가 같은 다른 포트(18080)는 그 포트로 치지 않는다"
fresh; listen 9999 18080
line INFO 9999 "server on 18080"
r="$(run mark)"; assert_exit "$T — 8080으로 보면" "${r%%$'\n'*}" "3"
assert_has "$T — 8080 서버 없음" "$r" "떠 있는 서버가 없다"
r="$(LOCAL_LOG_PORT=18080 run mark)"; assert_exit "$T — 18080으로 보면(양성 대조)" "${r%%$'\n'*}" "0"
assert_has "$T — 18080 mark" "$r" "mark 1"

# ── REQ-626 · check도 소속을 본다(리뷰 B2) ────────────────────────────────────
T="REQ-626 · 표시 뒤 서버가 내려가면 check도 exit 3"
fresh; listen 4242 8080; line INFO 4242 "started"
r="$(run mark)"; assert_exit "$T — mark" "${r%%$'\n'*}" "0"
no_listener
r="$(run check)"; assert_exit "$T" "${r%%$'\n'*}" "3"; assert_has "$T — 이유" "$r" "떠 있는 서버가 없다"
T="REQ-626 · 표시 뒤 다른 워크트리 서버가 포트를 잡으면 check도 exit 3"
listen 5151 8080
r="$(run check)"; assert_exit "$T" "${r%%$'\n'*}" "3"; assert_has "$T — 이유" "$r" "PID 5151"

# ── REQ-625 · 회전 뒤 새 파일이 표시보다 길어도 회전을 알아챈다(리뷰 R1 — 날짜 회전) ──
T="REQ-625 · 회전 뒤 새 파일이 표시 줄 수 이상이어도 새 파일 전체를 본다"
fresh; listen 4242 8080; line INFO 4242 "day-1 first"; line INFO 4242 "day-1 second"
r="$(run mark)"; assert_exit "$T — mark" "${r%%$'\n'*}" "0"
rm -f "$LOG"; line ERROR 4242 "day-2 failure"; line INFO 4242 "day-2 a"; line INFO 4242 "day-2 b"
r="$(run check)"; assert_exit "$T" "${r%%$'\n'*}" "1"; assert_has "$T — 회전 뒤 ERROR 줄" "$r" "day-2 failure"

# ── REQ-625 · NUL 바이트가 든 줄도 줄로 낸다(리뷰 R2 — grep이 binary로 보지 않게) ──
T="REQ-625 · NUL 바이트가 든 WARN 줄도 잡는다"
fresh; listen 4242 8080; line INFO 4242 "started"
r="$(run mark)"
printf '2026-12-09T10:00:00.000+09:00  WARN 4242 --- [booktimer] [main] c.b.SomeLogger : nul\000byte\r\n' >> "$LOG"
r="$(run check)"; assert_exit "$T" "${r%%$'\n'*}" "1"; assert_has "$T — 그 줄" "$r" "SomeLogger"

# ── REQ-626 · 모르는 인자는 exit 2 ────────────────────────────────────────────
T="REQ-626 · 모르는 인자는 exit 2"
r="$(run bogus)"; assert_exit "$T" "${r%%$'\n'*}" "2"; assert_has "$T — 사용법" "$r" "사용법"
r="$(run)"; assert_exit "$T — 인자 없음" "${r%%$'\n'*}" "2"

echo
if [ "$FAILED" = "0" ]; then echo "ok — local-log-gate contract ($CHECKS checks)"; exit 0; else echo "SOME FAILED"; exit 1; fi
