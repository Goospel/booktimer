#!/usr/bin/env bash
# prod-log.sh — 운영 앱 로그 꺼내기(읽기 전용, SSM Send-Command → 운영 서버(Lightsail 하이브리드 노드))
#
# 사용:
#   bash .claude/scripts/prod-log.sh [--since 60m] [--grep ERE] [--tail 200]   # --tail 0 = 개수만
#   bash .claude/scripts/prod-log.sh --coverage                                # 컨테이너별 로그 범위(내용 없음)
#   bash .claude/scripts/prod-log.sh --archive [이름] [--grep ERE] [--tail 200]       # 배포 보관본 — 이름 없으면 목록
#   bash .claude/scripts/prod-log.sh --caddy --grep <요청ID> [--since 60m] [--tail N]   # Caddy 접근 줄 — IP · UA는 원격에서 가림(줄 내용은 확인 뒤)
# 기본: app-blue · app-green 로그 `--since`(기본 60m)를 `--grep`(기본 = WARN · ERROR 줄 · 예외 첫 줄 · `Caused by:`
#   · `Started … in`)으로 거르고 끝 `--tail`(기본 200, 0~2000)줄을 stdout으로. 요약 `END matched=N shown=K scanned=M`은
#   stderr(matched = tail 전 개수). `--coverage`는 서비스(app-blue · app-green · caddy)마다 컨테이너 생성 시각 · 가장 오래된
#   로그 줄 시각(둘 다 UTC) · 로그 파일 바이트(회전분 포함) 한 줄 — `--since` · `--grep` · `--tail` 값은 쓰지 않는다(경계 검사는 그대로 받는다).
# `--archive`는 배포가 내린 앱 컨테이너 로그(`/opt/booktimer/logs/*.log.gz` — deploy-on-ec2.sh archive_logs, 7일 보관)를 읽는다.
#   이름 없이 주면 목록(`ls -l` — 이름 · 크기 · 시각, 최근 50, 내용 없음 · `--grep` · `--tail`은 쓰지 않는다), 목록의 이름을 그대로 주면
#   그 파일을 기본 필터 · `--grep` · `--tail`로 거른다. `--since` · `--coverage`와 함께 쓰지 않는다(exit 2). 없는 이름 · 폴더는 exit 1.
# `--caddy`는 caddy 서비스 접근 줄을 읽는다 — `--grep` 필수(없으면 exit 2)이고 요청 ID로 준다(IP · UA는 가려져서 맞지 않는다).
#   원격에서 IP · User-Agent · 프록시 헤더 값을 `-`로 바꾸고(쿼리 token · code · state도 가린다 — 오류 줄 대비) 줄은 4000자에서 자른다. `--archive` · `--coverage`와 함께 쓰지 않는다(exit 2).
# 원격 출력은 「gzip+base64 한 줄 + END 끝 줄」이라 한글 · CRLF가 깨지지 않고(T-186), 끝 줄이 없으면 Run Command가
#   표준출력 24,000자에서 자른 것이다 → exit 1. 원격 임시 파일은 /var/tmp에 mktemp + trap EXIT(2GB 서버의 tmpfs를 쓰지 않는다).
#
# 규칙:
#   - `--grep`에 이메일 · 토큰 · 비밀을 넣지 않는다 — base64로 싸도 원격 명령이 Run Command 기록에 30일 남는다.
#   - Actions에서 부르지 않는다 — 공개 레포라 로그가 공개된다. 꺼낸 출력의 줄 내용을 PR · 이슈 · 커밋에 붙이지 않는다(`END` 개수 · `--coverage` 시각 · 바이트는 원장에 적는다).
#   - 줄 내용(이용자 개인정보가 실릴 수 있다)을 Claude 대화로 꺼내는 것은 사용자 확인 뒤에만 — 처리방침의 국외 이전
#     고지 범위 밖이다(설계 2026-12-09 Q4가 풀릴 때까지). `--tail 0`(개수만) · `--coverage` · 개인정보 칸이 없는 고정 꼴 줄
#     (`일반 책 뉴스` · `toss-auth fail` · `Started BooktimerApplication`)은 된다.
#   - `--archive <이름>`의 줄 내용도 사용자 확인 뒤에만 Claude 대화로 꺼낸다(개수 `--tail 0` · `--archive` 목록 · 고정 꼴 줄은 된다).
#     실패 배포 보관본(`…-failed.log.gz`)은 기동 실패 출력이라 설정 값이 찍혔을 수 있다 — 줄 내용은 확인 뒤.
#   - `--caddy`의 줄 내용도 사용자 확인 뒤에만 Claude 대화로 꺼낸다(개수 `--tail 0`은 된다). IP · UA 가림은 블랙리스트라 가린 줄도 내용이다.
#
# 전제: AWS 프로필 booktimer 로그인(만료면 `aws login --profile booktimer`), python, base64, gzip, cygpath(Git Bash).
# 같은 계열: prod-db-query.sh(DB 읽기) · prod-unlink-log.sh(토스 연결 끊기 줄).
# 종료: 0 정상 · 1 인증 만료 · 원격 실패 · 잘림 · 2 사용법.
set -u
export PYTHONUTF8=1   # T-136 — Windows aws CLI가 cp949로 읽다 죽지 않게
PROFILE="${AWS_PROFILE_NAME:-booktimer}"
INSTANCE="${BOOKTIMER_EC2_INSTANCE:-mi-06228272d32560dce}"
USAGE="사용법: bash .claude/scripts/prod-log.sh [--since 60m] [--grep ERE] [--tail 200] | --coverage | --archive [이름] | --caddy --grep ERE  (-h 도움말)"
usage() { echo "$1" >&2; echo "$USAGE" >&2; exit 2; }

SINCE=60m
TAIL=200
PATTERN=' (WARN|ERROR) |^[^|]*\| (Caused by: )?[a-z][a-z0-9_]*(\.[a-z0-9_]+)+\.[A-Z][A-Za-z0-9_$]*(: |$)|Started [A-Za-z]+ in '
COVERAGE=0; ARCHIVE=0; ARCHIVE_NAME=""; SINCE_SET=0; CADDY=0; GREP_SET=0
while [ $# -gt 0 ]; do
  case "$1" in
    --since) SINCE="${2-}"; SINCE_SET=1; shift 2 2>/dev/null || shift ;;
    --archive) ARCHIVE=1; if [ $# -ge 2 ] && [ "${2#-}" = "$2" ]; then ARCHIVE_NAME="$2"; shift 2; else shift; fi ;;
    --grep) PATTERN="${2-}"; GREP_SET=1; shift 2 2>/dev/null || shift ;;
    --tail) TAIL="${2-}"; shift 2 2>/dev/null || shift ;;
    --coverage) COVERAGE=1; shift ;;
    --caddy) CADDY=1; shift ;;
    -h|--help) sed -n '2,33p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) usage "알 수 없는 인자: $1" ;;
  esac
done

# 경계 검사 — 어기면 aws를 부르지 않는다.
[[ "$SINCE" =~ ^[0-9]+[smh]$ ]] || usage "--since는 숫자+s|m|h로 준다(예 15m · 24h): $SINCE"
[[ "$TAIL" =~ ^[0-9]+$ ]] && [ "$TAIL" -le 2000 ] || usage "--tail은 0~2000 정수: $TAIL"
[ -n "$PATTERN" ] || usage "--grep이 비었다"
printf '' | grep -E -- "$PATTERN" >/dev/null 2>&1
[ $? -eq 2 ] && usage "--grep이 올바른 확장 정규식이 아니다"   # 원격에서 조용히 0건이 되는 것을 막는다
if [ "$ARCHIVE" = 1 ]; then
  { [ "$SINCE_SET" = 1 ] || [ "$COVERAGE" = 1 ]; } && usage "--archive는 --since · --coverage와 함께 쓰지 않는다(보관본은 통째로 읽는다)"
  [ -z "$ARCHIVE_NAME" ] || [[ "$ARCHIVE_NAME" =~ ^[0-9]{8}T[0-9]{6}Z-app-(blue|green)-(retired|failed)[.]log[.]gz$ ]] \
    || usage "--archive 이름은 목록에 나온 파일 이름 그대로(경로 없이): $ARCHIVE_NAME"
fi
if [ "$CADDY" = 1 ]; then
  { [ "$ARCHIVE" = 1 ] || [ "$COVERAGE" = 1 ]; } && usage "--caddy는 --archive · --coverage와 함께 쓰지 않는다"
  [ "$GREP_SET" = 1 ] || usage "--caddy는 --grep을 꼭 준다(요청 ID 등) — 접근 줄을 통째로 꺼내지 않는다"
fi

CUT=500
SOURCE="docker compose -f compose.prod.yaml logs --no-color --since $SINCE app-blue app-green"
if [ "$COVERAGE" = 1 ]; then
  PATTERN=.; TAIL=50; CUT=200
  SOURCE='for s in app-blue app-green caddy; do c=$(docker compose -f compose.prod.yaml ps -a -q $s); [ -n "$c" ] || continue; f=$(docker inspect -f '"'"'{{.LogPath}}'"'"' $c); echo "$s created=$(docker inspect -f '"'"'{{.Created}}'"'"' $c | cut -c1-19) oldest=$(docker logs --timestamps $c 2>&1 | head -n 1 | cut -c1-19) bytes=$(cat $f $f.* 2>/dev/null | wc -c)"; done'
fi
if [ "$ARCHIVE" = 1 ]; then
  if [ -n "$ARCHIVE_NAME" ]; then
    SOURCE="gzip -dc logs/$ARCHIVE_NAME"   # 이름은 위 정규식으로 잠갔다 — 경로 · 따옴표가 섞일 수 없다
  else
    PATTERN='[.]log[.]gz$'; TAIL=50; CUT=200
    SOURCE='ls -l logs/'                    # 이름이 UTC 시각으로 시작해 이름순 = 시간순 → tail 50 = 최근 50
  fi
fi
# IP · User-Agent · 프록시 헤더 값을 원격에서 「-」로 바꾼다(Q4 — 꺼낸 줄은 Run Command 기록에 30일 남는다).
# shortcut: 알려진 칸만 가린다 — 새 헤더가 IP를 실어 오면 여기에 더한다. 클라이언트 힌트(Sec-Ch-Ua*)는 브라우저 종류라 둔다.
REDACT='s/"(remote_ip|client_ip)": ?"[^"]*"/"\1":"-"/g; s/"(User-Agent|X-Forwarded-For|X-Real-Ip|Forwarded)": ?\[("([^"\\]|\\.)*",? ?)*\]/"\1":["-"]/g; s/([?&](token|code|state)=)[^&" ]*/\1REDACTED/g'   # 끝 식: 벨트 — Caddy 오류 · 응답 중단 줄도 전역 log default가 가리지만(REQ-660 · 661) 그 배포 앞 줄과 다음 회귀에 대비해 둔다
if [ "$CADDY" = 1 ]; then
  CUT=4000   # grep은 자르기 전에 한다(일치엔 영향 없음). status · resp_headers(요청 ID)가 2000자 뒤에 올 수 있어 보이는 꼴만 넓힌다
  RB64="$(printf '%s' "$REDACT" | base64 -w0)"
  # $T를 잠깐 빌린다(뒤에서 tail이 덮어쓰고 trap이 지운다). 표준오류도 $T로 — 따로 두면 가림을 거치지 않고 $T.raw로 샌다.
  # 파이프로 이으면 docker 실패가 sed의 0에 묻혀 「0건」으로 둔갑한다(PR-B 리뷰 B1 꼴). base64 글자는 따옴표 없이도 안전하다.
  SOURCE='docker compose -f compose.prod.yaml logs --no-color --since '"$SINCE"' caddy > "$T" 2>&1 && sed -E "$(echo '"$RB64"' | base64 -d)" "$T"'
fi
B64="$(printf '%s' "$PATTERN" | base64 -w0)"

# PowerShell의 `bash`는 WSL이다 — 그 안엔 Windows의 aws 로그인이 없어 아래 검사가 「인증 만료」로 오진한다(2026-12-10).
[ -n "${WSL_DISTRO_NAME:-}" ] && { echo "❌ WSL bash에서 실행됐다 — PowerShell이면 Git Bash로: & 'C:\\Program Files\\Git\\bin\\bash.exe' .claude/scripts/prod-log.sh …" >&2; exit 2; }

PY=""
for c in python3 python; do "$c" -c '' >/dev/null 2>&1 && { PY="$c"; break; }; done   # Windows python3는 스토어 스텁일 수 있다
[ -n "$PY" ] || { echo "실행되는 python을 찾을 수 없다(params.json 생성에 필요)" >&2; exit 2; }

aws sts get-caller-identity --profile "$PROFILE" >/dev/null 2>&1 || {
  echo "❌ AWS 인증이 만료됐거나 프로필 '$PROFILE'을 쓸 수 없다 — aws login --profile $PROFILE" >&2; exit 1; }

# 조립은 이어 붙이기로만 — "${x/SOURCE/$y}" 치환은 bash 5.2(patsub_replacement)에서 값 안 &를 「맞은 글자」로 바꾼다
# (스파이크: --coverage의 2>&1이 2>SOURCE1로 바뀌어 원격에 SOURCE1 파일이 생겼는데 출력은 멀쩡해 보였다).
# shortcut: cut -c는 바이트 단위라 경계에서 한글 한 자가 깨질 수 있다(표시만의 문제) — 문제 되면 원격에서 문자 단위로 자른다.
REMOTE='umask 077; cd /opt/booktimer || exit 1; T=$(mktemp -p /var/tmp prodlog.XXXXXX) || exit 1; trap '"'"'rm -f "$T" "$T.m" "$T.raw"'"'"' EXIT; trap '"'"'exit 1'"'"' INT TERM HUP; P=$(echo '"$B64"' | base64 -d) || exit 1; { '"$SOURCE"'; } > "$T.raw" 2>&1 || { echo "log source failed rc=$?" >&2; exit 1; }; grep -a -E -- "$P" "$T.raw" | cut -c1-'"$CUT"' > "$T.m"; tail -n '"$TAIL"' "$T.m" > "$T"; gzip -c "$T" | base64 -w0; echo; echo "END matched=$(wc -l < "$T.m") shown=$(wc -l < "$T") scanned=$(wc -l < "$T.raw")"'

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
REMOTE="$REMOTE" "$PY" -c 'import json,os,sys; sys.stdout.write(json.dumps({"commands":[os.environ["REMOTE"]]}))' > "$TMP/params.json"
P="$(cygpath -m "$TMP/params.json" 2>/dev/null || printf '%s' "$TMP/params.json")"

ID="$(aws ssm send-command --profile "$PROFILE" --instance-ids "$INSTANCE" --document-name AWS-RunShellScript \
  --parameters "file://$P" --query Command.CommandId --output text | tr -d '\r')"
[ -n "$ID" ] || { echo "send-command 실패" >&2; exit 1; }   # 파이프라 위 줄의 종료 코드는 tr의 것이다
inv() { aws ssm get-command-invocation --profile "$PROFILE" --command-id "$ID" --instance-id "$INSTANCE" --query "$1" --output text 2>/dev/null | tr -d '\r'; }
ST=""
for _ in $(seq 1 30); do
  ST="$(inv Status)"
  case "$ST" in Success|Failed|Cancelled|TimedOut) break ;; esac
  sleep 3
done
if [ "$ST" != Success ]; then
  echo "원격 명령 상태: ${ST:-알 수 없음}" >&2
  inv StandardErrorContent | head -n 20 >&2
  exit 1
fi

OUT="$(inv StandardOutputContent)"
END="$(printf '%s\n' "$OUT" | grep -E '^END matched=[0-9]+ shown=[0-9]+ scanned=[0-9]+$')"
[ -n "$END" ] || { echo "응답이 잘렸다(Run Command 24,000자) — --since · --grep · --tail로 좁혀라" >&2; exit 1; }
printf '%s\n' "$OUT" | head -n 1 | base64 -d | gzip -dc || { echo "응답을 풀지 못했다" >&2; exit 1; }
echo "$END" >&2
