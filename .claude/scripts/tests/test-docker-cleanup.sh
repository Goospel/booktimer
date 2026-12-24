#!/usr/bin/env bash
# Contract test for docker-cleanup.sh — 실 docker를 부르지 않는다(PATH 앞의 가짜 docker만).
# 겨누는 실패: ① 프로젝트 폴더를 BookTimer → Hootnote로 바꾼 뒤 그 폴더의 컨테이너를 「보호(타 프로젝트)」로
#   잘못 분류해, 세션 종료 훅이 조용히 아무것도 안 지운다(2026-12-11 폴더 이름 변경 점검).
#   ② 작업 폴더가 남아 있는(= 열린 작업의) 꺼진 DB를 다른 세션이 끝나며 데이터째 지운다(2026-12-23 리뷰).
set -u
S="$(cd "$(dirname "$0")/.." && pwd)/docker-cleanup.sh"
FAILED=0
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
RMS="$TMP/rm-calls"
# 실제로 있는 폴더는 live 하나뿐이다. 라벨은 docker가 주는 그대로 Windows 경로로 만든다.
mkdir -p "$TMP/stub" "$TMP/Hootnote/.claude/worktrees/live"
row() { printf '%s|%s|%s|%s\n' "$1" "$2" "$3" "$(cygpath -w "$TMP/$4")"; }
{
  row a1 exited  old-main  gone/BookTimer
  row a2 exited  new-main  gone/Hootnote
  row a3 exited  new-wt    Hootnote/.claude/worktrees/w1
  row a4 exited  other     hoseoGraduationProject/api
  row a5 exited  lookalike NotHootnoteApp
  row a6 running new-up    gone/Hootnote
  row a7 exited  live-wt   Hootnote/.claude/worktrees/live
  # 드라이브가 안 보이는 경로 — 없어진 것이 아니라 확인할 수 없는 것이다(빠진 외장 드라이브 · WSL에서 띄운 것).
  printf '%s\n' 'a8|exited|no-drive|?:\Hootnote\w' 'a9|exited|wsl-path|/mnt/c/Hootnote/w'
} > "$TMP/ps"
cat > "$TMP/stub/docker" <<EOF
#!/usr/bin/env bash
if [ "\$1" = ps ]; then cat "$TMP/ps"; exit 0; fi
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
check "멈췄어도 작업 폴더가 남아 있으면 안 지운다" "$(removed a7 && echo 1 || echo 0)"
check "드라이브가 안 보이면 안 지운다" "$(removed a8 && echo 1 || echo 0)"
check "WSL 경로 라벨이면 안 지운다" "$(removed a9 && echo 1 || echo 0)"
check "보존한 수를 알린다" "$(printf '%s' "$out" | grep -qF '작업 폴더가 남아 있거나 확인할 수 없는 멈춘 3개는 보존'; echo $?)"
check "보호 2개로 센다" "$(printf '%s' "$out" | grep -qF '보호(타 프로젝트) 2개'; echo $?)"

# -v 없이 지우면 MySQL의 이름 없는 볼륨(하나에 약 0.2GB)이 주인 없이 남는다.
check "REQ-11 · 기본 모드 rm에 -v가 붙는다" "$(grep -qxF 'rm -v a1' "$RMS"; echo $?)"
rm -f "$RMS"
PATH="$TMP/stub:$PATH" bash "$S" --all >/dev/null 2>&1
check "REQ-11 · --all의 멈춘 컨테이너 rm에 -v가 붙는다" "$(grep -qxF 'rm -v a1' "$RMS"; echo $?)"
check "REQ-11 · --all의 실행 중 컨테이너 rm에 -fv가 붙는다" "$(grep -qxF 'rm -fv a6' "$RMS"; echo $?)"
check "--all은 작업 폴더가 남아 있어도 지운다" "$(removed a7; echo $?)"

# WSL의 bash는 C:\ 경로를 못 봐 모든 작업 폴더를 「사라짐」으로 읽는다 — 아무것도 지우지 않고 멈춘다(T-282).
rm -f "$RMS"
WSL_DISTRO_NAME=Ubuntu PATH="$TMP/stub:$PATH" bash "$S" >/dev/null 2>&1; rc=$?
check "WSL bash에서 돌면 exit 2 (got $rc)" "$([ "$rc" = 2 ]; echo $?)"
check "WSL bash에서 돌면 하나도 안 지운다" "$([ ! -e "$RMS" ]; echo $?)"

echo
if [ "$FAILED" = 0 ]; then echo "ALL PASS"; exit 0; else echo "SOME FAILED"; exit 1; fi
