#!/usr/bin/env bash
# local-log-gate.sh — 로컬 확인 구간의 서버 로그 판정(REQ-624~626). CLAUDE.md 「🖥️ 프론트 검증」이 부른다.
#
# 사용(레포 루트에서): bash .claude/scripts/local-log-gate.sh mark    # 확인 직전 — 지금 줄 수를 표시 파일에
#                      bash .claude/scripts/local-log-gate.sh check   # 확인 뒤 — 표시 뒤 구간의 WARN·ERROR 줄
# 종료: 0 = 구간에 WARN·ERROR 0줄 · 1 = 있다(그 줄을 낸다) · 2 = 사용법
#       3 = 판정 불가 — 파일·표시 없음, 포트에 서버 없음, 그 서버 PID의 줄이 파일에 없음(다른 워크트리·메인 체크아웃 서버). 3은 통과가 아니다.
# 환경: LOCAL_LOG_FILE(기본 build/logs/app.log) · LOCAL_LOG_PORT(기본 8080)
# 소속 확인: Boot 기본 파일 패턴은 줄마다 ` <PID> --- `를 싣는다 — 포트를 LISTENING 하는 프로세스의 PID가 파일에 있어야 그 서버의 로그다.
#   Windows `netstat -ano` 꼴 전용 — 다른 OS면 LISTENING 줄을 못 찾아 판정 불가(3)로 닫힌다.
# 회전(10MB · 날짜 변경): 표시에 줄 수와 첫 줄을 함께 적어, 줄 수가 줄었거나 첫 줄이 바뀌었으면 새 파일 전체를 본다.
# shortcut: 회전된 .gz 쪽 구간(표시 ~ 회전 직전)은 안 본다 — 자정을 넘기는 긴 확인이 잦으면 넓힌다.
# shortcut: PID 재사용으로 옛 줄이 우연히 맞을 수 있다 — 드물어 무시한다.
set -u
LOG="${LOCAL_LOG_FILE:-build/logs/app.log}"; MARK="$LOG.gate-mark"; PORT="${LOCAL_LOG_PORT:-8080}"
listener_pid() { netstat -ano 2>/dev/null | tr -d '\r' | awk -v p=":$PORT" '$4 == "LISTENING" && substr($2, length($2) - length(p) + 1) == p { print $5; exit }'; }
belongs() {
  local pid; pid="$(listener_pid)"
  [ -n "$pid" ] || { echo "판정 불가 — $PORT 에 떠 있는 서버가 없다" >&2; return 1; }
  grep -q " $pid --- " "$LOG" || { echo "판정 불가 — $PORT 서버(PID $pid)의 줄이 $LOG 에 없다 — 다른 워크트리에서 띄운 서버인가" >&2; return 1; }
}
case "${1:-}" in
  mark)
    [ -s "$LOG" ] || { echo "판정 불가 — $LOG 가 없다" >&2; exit 3; }
    belongs || exit 3
    { wc -l < "$LOG" | tr -d ' '; head -n 1 "$LOG"; } > "$MARK"; echo "mark $(head -n 1 "$MARK")" ;;
  check)
    { [ -s "$LOG" ] && [ -s "$MARK" ]; } || { echo "판정 불가 — $LOG 또는 표시가 없다(mark를 먼저)" >&2; exit 3; }
    belongs || exit 3
    n="$(head -n 1 "$MARK")"; total="$(wc -l < "$LOG" | tr -d ' ')"
    { [ "$total" -ge "$n" ] && [ "$(head -n 1 "$LOG")" = "$(sed -n 2p "$MARK")" ]; } || { echo "파일이 회전됐다 — 지금 파일 전체를 본다" >&2; n=0; }
    hits="$(tail -n +"$((n + 1))" "$LOG" | grep -aE ' (WARN|ERROR) [0-9]+ --- ')"
    if [ -z "$hits" ]; then echo "ok — 구간 $((total - n))줄 · WARN·ERROR 0줄"; exit 0; fi
    printf '%s\n' "$hits"; exit 1 ;;
  *) echo "사용법: bash .claude/scripts/local-log-gate.sh mark|check" >&2; exit 2 ;;
esac
