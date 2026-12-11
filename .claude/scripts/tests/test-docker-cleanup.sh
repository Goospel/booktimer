#!/usr/bin/env bash
# Contract test for docker-cleanup.sh — 실 docker를 부르지 않는다(PATH 앞의 가짜 docker만).
# 겨누는 실패: 프로젝트 폴더를 BookTimer → Hootnote로 바꾼 뒤 그 폴더의 컨테이너를 「보호(타 프로젝트)」로
#   잘못 분류해, 세션 종료 훅이 조용히 아무것도 안 지운다(2026-12-11 폴더 이름 변경 점검).
set -u
S="$(cd "$(dirname "$0")/.." && pwd)/docker-cleanup.sh"
FAILED=0
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
RMS="$TMP/rm-calls"
mkdir -p "$TMP/stub"
cat > "$TMP/stub/docker" <<EOF
#!/usr/bin/env bash
if [ "\$1" = ps ]; then
  echo 'a1|exited|old-main|C:\\Users\\kimsa\\ClaudeProjects\\BookTimer'
  echo 'a2|exited|new-main|C:\\Users\\kimsa\\ClaudeProjects\\Hootnote'
  echo 'a3|exited|new-wt|C:\\Users\\kimsa\\ClaudeProjects\\Hootnote\\.claude\\worktrees\\w1'
  echo 'a4|exited|other|C:\\Users\\kimsa\\hoseoGraduationProject\\api'
  echo 'a5|exited|lookalike|C:\\Users\\kimsa\\NotHootnoteApp'
  echo 'a6|running|new-up|C:\\Users\\kimsa\\ClaudeProjects\\Hootnote'
  exit 0
fi
if [ "\$1" = rm ]; then echo "\$*" >> "$RMS"; exit 0; fi
exit 0
EOF
chmod +x "$TMP/stub/docker"

check() {  # $1=label $2=조건 결과(0이면 통과)
  if [ "$2" = 0 ]; then echo "PASS: $1"; else echo "FAIL: $1"; FAILED=1; fi
}
removed() { grep -qE "(^| )$1( |\$)" "$RMS" 2>/dev/null; }

out="$(PATH="$TMP/stub:$PATH" bash "$S" 2>&1)"; rc=$?
check "기본 모드 exit 0 (got $rc)" "$([ "$rc" = 0 ]; echo $?)"
check "옛 BookTimer 폴더 컨테이너는 지운다" "$(removed a1; echo $?)"
check "Hootnote 메인 폴더 컨테이너도 지운다" "$(removed a2; echo $?)"
check "Hootnote 워크트리 컨테이너도 지운다" "$(removed a3; echo $?)"
check "다른 프로젝트는 보호" "$(removed a4 && echo 1 || echo 0)"
check "경로 조각이 Hootnote로 시작하지 않으면 보호" "$(removed a5 && echo 1 || echo 0)"
check "기본 모드는 실행 중(Up)을 안 지운다" "$(removed a6 && echo 1 || echo 0)"
check "보호 2개로 센다" "$(printf '%s' "$out" | grep -qF '보호(타 프로젝트) 2개'; echo $?)"

echo
if [ "$FAILED" = 0 ]; then echo "ALL PASS"; exit 0; else echo "SOME FAILED"; exit 1; fi
