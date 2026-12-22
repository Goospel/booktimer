#!/usr/bin/env bash
# Contract test for prod-unlink-log.sh — 실 AWS를 부르지 않는다(PATH 앞의 가짜 aws만).
# 겨누는 실패: PowerShell의 `bash`(WSL)에서 돌면 Windows의 aws 로그인이 없어 「인증 만료」로 오진한다(T-282)
#   · 분 인자 검사 구멍.
set -u
S="$(cd "$(dirname "$0")/.." && pwd)/prod-unlink-log.sh"
FAILED=0
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
CALLS="$TMP/aws-calls"
mkdir -p "$TMP/stub"
printf '#!/usr/bin/env bash\necho "$*" >> "%s"\nexit 255\n' "$CALLS" > "$TMP/stub/aws"   # sts를 실패시키고 호출을 적는다
chmod +x "$TMP/stub/aws"

check() {  # $1=label $2=조건 결과(0이면 통과)
  if [ "$2" = 0 ]; then echo "PASS: $1"; else echo "FAIL: $1"; FAILED=1; fi
}

# WSL bash — aws를 부르기 전에 Git Bash로 다시 하라며 exit 2
out="$(export PATH="$TMP/stub:$PATH" WSL_DISTRO_NAME=Ubuntu; bash "$S" 30 2>&1)"; rc=$?
check "WSL bash → exit 2 (got $rc)" "$([ "$rc" = 2 ]; echo $?)"
check "WSL bash → Git Bash 안내" "$(printf '%s' "$out" | grep -qF 'Git Bash'; echo $?)"
check "WSL bash → 인증 만료라고 하지 않는다" "$(printf '%s' "$out" | grep -qF '인증이 만료' && echo 1 || echo 0)"
check "WSL bash → aws를 부르지 않는다" "$([ ! -e "$CALLS" ]; echo $?)"

# 양성 대조 — WSL_DISTRO_NAME이 없으면 가드를 지나 가짜 aws까지 간다
out="$(export PATH="$TMP/stub:$PATH"; unset WSL_DISTRO_NAME; bash "$S" 30 2>&1)"; rc=$?
check "WSL 아님 → 인증 실패 exit 1 (got $rc)" "$([ "$rc" = 1 ]; echo $?)"
check "WSL 아님 → 인증 안내" "$(printf '%s' "$out" | grep -qF '인증이 만료'; echo $?)"
check "WSL 아님 → aws까지 간다" "$([ -e "$CALLS" ]; echo $?)"

# 분 인자 검사는 가드보다 먼저 — 숫자가 아니면 exit 2, aws 안 부름
rm -f "$CALLS"
out="$(export PATH="$TMP/stub:$PATH"; unset WSL_DISTRO_NAME; bash "$S" abc 2>&1)"; rc=$?
check "숫자 아닌 분 → exit 2 (got $rc)" "$([ "$rc" = 2 ]; echo $?)"
check "숫자 아닌 분 → aws를 부르지 않는다" "$([ ! -e "$CALLS" ]; echo $?)"

echo
if [ "$FAILED" = 0 ]; then echo "ALL PASS"; exit 0; else echo "SOME FAILED"; exit 1; fi
