#!/usr/bin/env bash
# Contract test for prod-log.sh (로그·관측성 1차 PR-B — REQ-600 ~ 602 · REQ-627 · 1차-b REQ-619 · 622).
# 실 AWS · 운영 서버를 부르지 않는다 — PATH 앞의 가짜 aws · docker만 쓴다(운영 로그가 CI 공개 로그에 실릴 길이 없다).
#
# 가짜 aws의 send-command는 받은 params.json에서 원격 명령을 꺼내 /opt/booktimer · /var/tmp를 임시 폴더로 바꿔
# 가짜 docker와 함께 실제로 돌린다 — 보내기 · 원격 · 받기가 한 번에 돈다. 원격 명령을 못 꺼내면 그 사례는 FAIL이다
# (빈 명령 실행이 통과로 둔갑하지 않게). FAKE_OUT 파일을 두면 실행 대신 그 내용을 돌려준다(FAKE_CRLF=1이면 줄마다 CR).
#
# 겨누는 실패: 한글 깨짐 · CRLF · 24,000자 잘림을 못 알아챔 · matched/shown 혼동 · /var/tmp 잔재 · mktemp 실패 뒤 계속 감
#   · 조립 치환 사고(bash 5.2 patsub_replacement — `2>&1`이 `2>SOURCE1`로) · 경계 검사 구멍 · --grep 원문이 원격 명령에 실림.
set -u
S="$(cd "$(dirname "$0")/.." && pwd)/prod-log.sh"
FAILED=0; N=0
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
STUB="$W/stub"; mkdir -p "$STUB" "$W/dlogs"

PY=""
for c in python3 python; do "$c" -c '' >/dev/null 2>&1 && { PY="$(command -v "$c")"; break; }; done
[ -n "$PY" ] || { echo "FAIL: 실행되는 python이 없다"; exit 1; }
export FAKE_W="$W" FAKE_PY="$PY"

# ── 가짜 aws ────────────────────────────────────────────────────────────────
cat > "$STUB/aws" <<'EOF'
#!/usr/bin/env bash
W="$FAKE_W"
echo "$*" >> "$W/calls"
q=""; params=""; sub=""; prev=""
for a in "$@"; do
  case "$prev" in --query) q="$a" ;; --parameters) params="$a" ;; esac
  case "$a" in sts|send-command|get-command-invocation) [ -z "$sub" ] && sub="$a" ;; esac
  prev="$a"
done
case "$sub" in
  sts) [ -e "$W/sts-fail" ] && exit 255; echo '{}'; exit 0 ;;
  send-command)
    [ -e "$W/send-fail" ] && { echo "An error occurred (AccessDenied)" >&2; exit 255; }
    cp "${params#file://}" "$W/params.json" || { echo "params.json 복사 실패: $params" >> "$W/fakeerr"; exit 1; }
    if [ -z "${FAKE_OUT:-}" ]; then
      cmd="$("$FAKE_PY" -c 'import json,sys; print(json.load(open(sys.argv[1]))["commands"][0])' "$W/params.json" 2>/dev/null | tr -d '\r')"
      [ -n "$cmd" ] || { echo "원격 명령을 못 찾았다" >> "$W/fakeerr"; echo cmd-fake; exit 0; }
      cmd="${cmd//\/opt\/booktimer/"$W/opt"}"   # 바꿀 값은 따옴표로 — 값 안 &가 「맞은 글자」로 바뀌지 않게
      cmd="${cmd//\/var\/tmp/"$W/vartmp"}"
      (bash -c "$cmd") > "$W/out" 2> "$W/err"; echo $? > "$W/rc"
    fi
    echo cmd-fake; exit 0 ;;
  get-command-invocation)
    case "$q" in
      Status)
        if [ -e "$W/status" ]; then cat "$W/status"
        elif [ "$(cat "$W/rc" 2>/dev/null || echo 0)" = 0 ]; then echo Success; else echo Failed; fi ;;
      StandardOutputContent)
        if [ -n "${FAKE_OUT:-}" ]; then
          if [ "${FAKE_CRLF:-0}" = 1 ]; then sed 's/$/\r/' "$FAKE_OUT"; else cat "$FAKE_OUT"; fi
        else cat "$W/out" 2>/dev/null; fi ;;
      StandardErrorContent) cat "$W/err" 2>/dev/null ;;
    esac
    exit 0 ;;
esac
echo "모르는 호출: $*" >> "$W/fakeerr"; exit 1
EOF

# ── 가짜 docker ─────────────────────────────────────────────────────────────
cat > "$STUB/docker" <<'EOF'
#!/usr/bin/env bash
W="$FAKE_W"
echo "$*" >> "$W/docker-calls"
case "$1" in
  compose)
    case " $* " in
      *" logs "*)
        [ -e "$W/docker-fail" ] && { echo "no such service: app-blue" >&2; exit 1; }
        [ -e "$W/docker-stderr" ] && echo '{"remote_ip": "203.0.113.99"}' >&2   # 성공 때도 표준오류로 줄을 낸다
        if [ -e "$W/fixture-alt.log" ]; then cat "$W/fixture-alt.log"; else cat "$W/fixture.log"; fi ;;
      *" ps "*) case "${!#}" in app-blue) echo cid-blue ;; caddy) echo cid-caddy ;; esac ;;  # app-green은 없다
    esac ;;
  inspect)
    case "$3" in
      *LogPath*) echo "$W/dlogs/$4.log" ;;
      *Created*) echo "2026-12-01T00:00:00.123456789Z" ;;
    esac ;;
  logs) for i in 1 2 3; do echo "2026-12-01T00:00:0${i}.000000000Z line $i"; done ;;
esac
EOF
chmod +x "$STUB/aws" "$STUB/docker"

head -c 1000 /dev/zero > "$W/dlogs/cid-blue.log"; head -c 500 /dev/zero > "$W/dlogs/cid-blue.log.1"
head -c 200 /dev/zero > "$W/dlogs/cid-caddy.log"

# 픽스처 300줄 — 기본 필터에 걸리는 줄 251(WARN 240 · 예외 첫 줄 3 · Started 1 · ERROR 7, 끝 줄은 한글) · 안 걸리는 줄 49
{
  for i in $(seq 1 240); do echo "app-blue-1  | 2026-12-09T00:00:00.000Z  WARN 1 --- [booktimer] [main] c.b.Foo : 경고 $i"; done
  for i in $(seq 1 46); do echo "app-blue-1  | 2026-12-09T00:00:00.000Z  INFO 1 --- [booktimer] [main] c.b.Foo : 보통 줄 $i"; done
  echo "app-blue-1  | java.lang.IllegalStateException: boom"
  printf 'app-blue-1  | \tat com.booktimer.Foo.bar(Foo.java:1)\n'
  echo "app-blue-1  | Caused by: java.io.IOException: io"
  echo 'app-blue-1  | com.booktimer.Foo$Inner'
  printf 'app-blue-1  | \t... 3 common frames omitted\n'
  echo "app-blue-1  | 2026-12-09T00:00:00.000Z  INFO 1 --- [booktimer] [main] c.b.BooktimerApplication : Started BooktimerApplication in 12.3 seconds"
  for i in $(seq 1 6); do echo "app-green-1  | 2026-12-09T00:00:01.000Z ERROR 1 --- [booktimer] [main] c.b.Bar : 오류 $i"; done
  echo "app-green-1  | 2026-12-09T00:00:01.000Z  INFO 1 --- [booktimer] [main] c.b.Bar : 보통 끝"
  echo "app-green-1  | 2026-12-09T00:00:02.000Z ERROR 1 --- [booktimer] [main] c.b.GeneralBookNewsFeed : 일반 책 뉴스 마지막 한글 줄"
} > "$W/fixture.log"

# ── 도우미 ──────────────────────────────────────────────────────────────────
CASE=""; BAD=""; RC=""
reset() {
  rm -rf "$W/opt" "$W/vartmp" "$W/calls" "$W/docker-calls" "$W/params.json" "$W/out" "$W/err" "$W/rc" "$W/status" "$W/sts-fail" "$W/fakeerr" "$W/send-fail" "$W/docker-fail" "$W/docker-stderr" "$W/fixture-alt.log"
  mkdir -p "$W/opt" "$W/vartmp"; : > "$W/calls"; : > "$W/docker-calls"
  unset FAKE_OUT FAKE_CRLF
}
begin() { CASE="$1"; BAD=""; reset; }
run() {
  PATH="$STUB:$PATH" bash "$S" "$@" > "$W/so" 2> "$W/se"; RC=$?
  [ -e "$W/fakeerr" ] && { BAD="$BAD; 가짜 aws: $(tr '\n' ' ' < "$W/fakeerr")"; rm -f "$W/fakeerr"; }
  return 0
}
need() { local d="$1"; shift; "$@" || BAD="$BAD; $d"; }
end() {
  N=$((N + 1))
  if [ -z "$BAD" ]; then echo "PASS: $CASE"; else echo "FAIL: $CASE —${BAD#;} (exit $RC)"; FAILED=1; fi
}
rc_is() { [ "$RC" = "$1" ]; }
has() { grep -qF -- "$2" "$W/$1" 2>/dev/null; }
hasnt() { ! grep -qF -- "$2" "$W/$1" 2>/dev/null; }
nlines() { [ "$(wc -l < "$W/$1" | tr -d ' ')" = "$2" ]; }
empty_dir() { [ -d "$W/$1" ] && [ -z "$(ls -A "$W/$1")" ]; }
no_send() { ! grep -q 'send-command' "$W/calls"; }
maxlen_le() { [ "$(awk '{ if (length > m) m = length } END { print m + 0 }' "$W/$1")" -le "$2" ]; }

# ── REQ-600 ─────────────────────────────────────────────────────────────────
begin "REQ-600 · 기본 필터로 꺼내 한글 줄을 그대로 낸다"
run
need "exit 0" rc_is 0
need "한글 끝 줄" has so "일반 책 뉴스 마지막 한글 줄"
need "WARN 줄" has so "경고 240"
need "예외 첫 줄" has so "java.lang.IllegalStateException: boom"
need "Caused by" has so "Caused by: java.io.IOException: io"
need "\$Inner" has so 'com.booktimer.Foo$Inner'
need "Started" has so "Started BooktimerApplication in "
need "INFO 줄은 없다" hasnt so "보통 줄"
need "at 프레임은 없다" hasnt so "Foo.java:1"
need "frames omitted는 없다" hasnt so "common frames omitted"
end

begin "REQ-600 · --tail 0은 줄 없이 개수만 낸다"
run --tail 0
need "exit 0" rc_is 0
need "stdout 0줄" nlines so 0
need "END 줄" has se "END matched=251 shown=0 scanned=300"
end

begin "REQ-600 · --since와 --tail이 원격 명령에 실린다"
run --since 15m --tail 7
need "exit 0" rc_is 0
need "원격 명령의 --since" has params.json "--since 15m"
need "원격 명령의 tail" has params.json "tail -n 7 "
need "docker가 받은 --since" has docker-calls "--since 15m"
need "7줄" nlines so 7
need "END shown=7" has se "END matched=251 shown=7 scanned=300"
end

# ── REQ-601 ─────────────────────────────────────────────────────────────────
printf '%s\n' "가 한글 줄 하나" "둘째 줄 — 끝" > "$W/expect-crlf"
{ gzip -c "$W/expect-crlf" | base64 -w0; echo; echo "END matched=2 shown=2 scanned=9"; } > "$W/fake-ok"
gzip -c "$W/expect-crlf" | base64 -w0 > "$W/fake-cut"; echo >> "$W/fake-cut"

begin "REQ-601 · CRLF 응답도 같은 결과"
export FAKE_OUT="$W/fake-ok" FAKE_CRLF=1
run
need "exit 0" rc_is 0
need "stdout이 원문과 같다" cmp -s "$W/so" "$W/expect-crlf"
need "END 줄" has se "END matched=2 shown=2 scanned=9"
# Git Bash grep은 CR을 떼고 base64 -d는 CR에 「invalid input」을 내도 풀기를 마친다 — 위 단언만으로는 CR 처리가
# 빠져도 Windows에서 초록이다(돌연변이 실측). stderr가 END 한 줄뿐이고 CR이 없어야 한다.
need "stderr는 END 한 줄뿐" nlines se 1
need "stderr에 CR 없음" hasnt se $'\r'
end

begin "REQ-601 · 끝 표지가 없으면 잘림으로 exit 1"
export FAKE_OUT="$W/fake-cut"
run
need "exit 1" rc_is 1
need "stdout 0줄" nlines so 0
need "잘림 안내" has se "잘렸다"
end

begin "REQ-601 · 원격 명령을 가짜 docker로 돌리면 matched는 tail 전 · shown은 낸 줄 · 한글이 왕복한다"
run
need "exit 0" rc_is 0
need "END 줄" has se "END matched=251 shown=200 scanned=300"
need "200줄" nlines so 200
need "한글 끝 줄" has so "일반 책 뉴스 마지막 한글 줄"
end

begin "REQ-601 · 원격 실행 뒤 작업 폴더와 /var/tmp에 남는 파일이 없다"
run
need "같은 실행의 END 줄" has se "END matched=251"
need "/var/tmp 자리 비었다" empty_dir vartmp
need "작업 폴더 비었다" empty_dir opt
end

begin "REQ-601 · 원격 틀은 /var/tmp에 mktemp하고 EXIT trap으로 지운다"
run
need "mktemp -p /var/tmp" has params.json "mktemp -p /var/tmp"
need "trap rm -f" has params.json "trap 'rm -f"
need "EXIT" has params.json "' EXIT;"
end

begin "REQ-601 · mktemp가 실패하면 exit 1이고 아무것도 쓰지 않는다"
rm -rf "$W/vartmp"
run
need "보냈다" has calls "send-command"
need "원격 exit 1" has rc "1"
need "exit 1" rc_is 1
need "stdout 0줄" nlines so 0
need "상태를 알린다" has se "Failed"
need "작업 폴더 비었다" empty_dir opt
end

# ── REQ-602 ─────────────────────────────────────────────────────────────────
begin "REQ-602 · 잘못된 --since는 exit 2이고 aws를 부르지 않는다"
for v in 1d 60 '5m;rm' ''; do
  reset; run --since "$v"
  need "since=$v exit 2" rc_is 2
  need "since=$v aws 0회" nlines calls 0
  need "since=$v 사용법" has se "사용법"
done
end

begin "REQ-602 · 잘못된 --tail은 exit 2"
for v in -1 2001 x ''; do
  reset; run --tail "$v"
  need "tail=$v exit 2" rc_is 2
  need "tail=$v aws 0회" nlines calls 0
  need "tail=$v 사용법" has se "사용법"
done
end

begin "REQ-602 · 잘못된 정규식은 exit 2"
for v in '(' '[' ''; do
  reset; run --grep "$v"
  need "grep=$v exit 2" rc_is 2
  need "grep=$v aws 0회" nlines calls 0
done
end

begin "REQ-602 · --grep 원문은 원격 명령에 없고 그 base64가 있다 · params.json은 ASCII"
PAT='일반 책 뉴스|x-never'
run --grep "$PAT" --tail 1
need "commands" has params.json '"commands"'
need "base64가 있다" has params.json "$(printf '%s' "$PAT" | base64 -w0)"
need "원문이 없다" hasnt params.json "일반 책 뉴스"
need "ASCII" eval '[ "$(LC_ALL=C tr -d "\000-\177" < "$W/params.json" | wc -c | tr -d " ")" = 0 ]'
need "한글 패턴이 원격 grep에 닿았다" has se "END matched=1 shown=1 scanned=300"
end

# ── REQ-627 ─────────────────────────────────────────────────────────────────
begin "REQ-627 · --coverage는 서비스마다 생성 시각 · 가장 오래된 줄 · 바이트를 내고 없는 서비스는 건너뛴다"
run --coverage
need "exit 0" rc_is 0
need "app-blue 줄" has so "app-blue created=2026-12-01T00:00:00 oldest=2026-12-01T00:00:01 bytes=1500"
need "caddy 줄" has so "caddy created=2026-12-01T00:00:00 oldest=2026-12-01T00:00:01 bytes=200"
need "app-green 없음" hasnt so "app-green"
need "2>&1 | head -n 1 그대로" has params.json "2>&1 | head -n 1"
need "로그 본문은 안 읽는다" hasnt docker-calls "logs --no-color"
need "작업 폴더 비었다(조립 잔재 0)" empty_dir opt
end

# ── 엣지 ────────────────────────────────────────────────────────────────────
begin "엣지 · 0건이면 출력 0줄 · matched=0 · exit 0"
run --grep 'NO-SUCH-LINE-XYZ'
need "exit 0" rc_is 0
need "stdout 0줄" nlines so 0
need "END 줄" has se "END matched=0 shown=0 scanned=300"
end

begin "엣지 · 인증이 만료되면 exit 1과 aws login 안내 · 보내지 않는다"
touch "$W/sts-fail"
run
need "exit 1" rc_is 1
need "aws login 안내" has se "aws login --profile booktimer"
need "보내지 않았다" no_send
end

begin "엣지 · WSL bash에서 돌면 인증 만료라고 오진하지 않고 Git Bash로 다시 하라며 멈춘다"
# PowerShell의 `bash`는 WSL이다 — 그 안엔 Windows의 aws 로그인이 없어, 로그인해도 「인증 만료」가 반복됐다(2026-12-10).
touch "$W/sts-fail"
WSL_DISTRO_NAME=Ubuntu run
need "exit 2" rc_is 2
need "Git Bash 안내" has se "Git Bash"
need "인증 만료라고 하지 않는다" hasnt se "인증이 만료"
need "aws를 부르지 않았다" nlines calls 0
end

begin "엣지 · 상태가 Success가 아니면 출력을 풀지 않고 exit 1과 상태"
echo TimedOut > "$W/status"
run
need "exit 1" rc_is 1
need "상태" has se "TimedOut"
need "stdout 0줄" nlines so 0
end

begin "엣지 · 원격 로그 출처(docker)가 실패하면 0건이 아니라 exit 1(리뷰 B1 — 조용한 구간과 구별)"
touch "$W/docker-fail"
run
need "exit 1" rc_is 1
need "출처 실패 안내" has se "log source failed"
need "END 줄로 통과시키지 않는다" hasnt se "END matched=0"
end

begin "엣지 · NUL 바이트가 든 줄도 줄로 센다(리뷰 권고 4)"
{ echo "app-blue-1  | x  WARN 1 --- [b] [m] c.b.A : 하나"
  printf 'app-blue-1  | x  WARN 1 --- [b] [m] c.b.A : nul\000byte\n'
  echo "app-blue-1  | x  WARN 1 --- [b] [m] c.b.A : 셋"; } > "$W/fixture-alt.log"
run
need "exit 0" rc_is 0
need "세 줄 모두 matched" has se "END matched=3 shown=3 scanned=3"
end

begin "엣지 · 응답 첫 줄을 풀지 못하면 exit 1(리뷰 권고 6 — 디코드 실패를 통과시키지 않는다)"
{ echo "not-base64-garbage!!"; echo "END matched=1 shown=1 scanned=1"; } > "$W/fake-garbage"
export FAKE_OUT="$W/fake-garbage"
run
need "exit 1" rc_is 1
need "풀지 못했다" has se "풀지 못했다"
end

begin "엣지 · send-command가 실패하면 폴링 없이 바로 exit 1(리뷰 권고 3)"
touch "$W/send-fail"
run
need "exit 1" rc_is 1
need "send-command 실패 안내" has se "send-command 실패"
need "상태를 묻지 않았다" hasnt calls "get-command-invocation"
end

# ── REQ-619 (1차-b PR-H) ────────────────────────────────────────────────────
ARCH=20261211T010203Z-app-blue-retired.log.gz
arch_fixture() {
  mkdir -p "$W/opt/logs"
  gzip -c "$W/fixture.log" > "$W/opt/logs/$ARCH"
  gzip -c /dev/null > "$W/opt/logs/20261210T000000Z-app-green-failed.log.gz"
}

begin "REQ-619 · --archive는 보관본 목록(이름 · 크기)만 내고 내용은 내지 않는다"
arch_fixture
run --archive
need "exit 0" rc_is 0
need "보관본 이름" has so "$ARCH"
need "실패 보관본 이름" has so "20261210T000000Z-app-green-failed.log.gz"
need "내용은 없다" hasnt so "경고 1"
need "두 개" has se "END matched=2 "
end

begin "REQ-619 · --archive <이름>은 그 보관본을 기본 필터로 거른다(한글이 왕복한다)"
arch_fixture
run --archive "$ARCH"
need "exit 0" rc_is 0
need "한글 끝 줄" has so "일반 책 뉴스 마지막 한글 줄"
need "INFO 줄은 없다" hasnt so "보통 줄"
need "matched는 tail 전" has se "END matched=251 shown=200 "
end

begin "REQ-619 · 경로가 섞인 이름은 exit 2이고 aws를 부르지 않는다(같은 사례의 올바른 이름은 exit 0)"
arch_fixture
run --archive ../.env
need "exit 2" rc_is 2
need "보내지 않는다" no_send
run --archive "x/20261211T010203Z-app-blue-retired.log.gz"
need "앞에 경로 → exit 2(정규식 ^)" rc_is 2
need "앞에 경로 → 보내지 않는다" no_send
run --archive "20261211T010203Z-app-blue-retired.log.gz;id"
need "뒤에 꼬리 → exit 2(정규식 \$)" rc_is 2
need "뒤에 꼬리 → 보내지 않는다" no_send
run --archive "$ARCH"
need "올바른 이름은 exit 0" rc_is 0
end

begin "REQ-619 · --archive를 --since · --caddy · --coverage와 함께 주면 exit 2이고 보내지 않는다(같은 사례의 --archive 단독은 exit 0)"
arch_fixture
for extra in "--since 10m" "--coverage" "--caddy"; do
  run --archive $extra
  need "--archive $extra → exit 2" rc_is 2
done
need "보내지 않는다" no_send
run --archive
need "단독은 exit 0" rc_is 0
end

begin "엣지 · 없는 logs 폴더 · 없는 보관본 이름은 0건이 아니라 exit 1"
run --archive
need "폴더 없음 → exit 1" rc_is 1
need "원천 실패를 알린다" has se "log source failed"
arch_fixture
run --archive 20261201T000000Z-app-blue-retired.log.gz
need "없는 이름 → exit 1" rc_is 1
end

# ── REQ-622 (1차-b PR-I) ────────────────────────────────────────────────────
# 실 Caddy 줄 꼴(test-caddy-log.sh가 CI run 48740747923에서 찍은 줄 — console · 콜론 뒤 공백 · resp_headers 끝) + 어려운 UA(] · \")
caddy_fixture() {
  cat > "$W/fixture-alt.log" <<'EOF'
caddy-1  | 2026/12/11 07:58:50.574 INFO http.log.access.log0 handled request {"request": {"remote_ip": "203.0.113.7", "remote_port": "59306", "client_ip": "203.0.113.7", "proto": "HTTP/1.1", "method": "GET", "host": "booktimer.app", "uri": "/robots.txt", "headers": {"X-Forwarded-For": ["198.51.100.9"], "X-Real-Ip": ["198.51.100.10"], "Forwarded": ["for=198.51.100.11"], "User-Agent": ["Mozilla/5.0 (X) [FBAN/FBIOS;FBAV/1] \"q\" SECRET-UA"], "Accept": ["*/*"]}}, "status": 200, "resp_headers": {"X-Request-Id": ["0123456789abcdef"], "Server": ["Caddy"]}}
caddy-1  | 2026/12/11 07:58:51.000 INFO http.log.access.log0 handled request {"request": {"remote_ip": "2001:db8::1", "client_ip": "2001:db8::1", "uri": "/other", "headers": {"User-Agent": ["Wget"]}}, "status": 404, "resp_headers": {"X-Request-Id": ["fedcba9876543210"]}}
{"level":"error","ts":1765439932.0,"logger":"http.log.error.log0","msg":"dial tcp: connection refused","request":{"remote_ip":"203.0.113.8","method":"GET","uri":"/login?token=SECRET-TOK-ERR&x=1"},"status":502}
EOF
  # 긴 Accept — 요청 ID(resp_headers)가 2000자 뒤(줄 ≈ 2.3천 자)와 4000자 뒤(≈ 5천 자)에 온다
  local a2 a4
  a2="$(printf 'text/html;q=0.9,%.0s' $(seq 1 130))"; a4="$(printf 'text/html;q=0.9,%.0s' $(seq 1 300))"
  printf 'caddy-1  | 2026/12/11 07:58:53.000 INFO http.log.access.log0 handled request {"request": {"remote_ip": "203.0.113.9", "uri": "/long", "headers": {"Accept": ["%s"]}}, "status": 200, "resp_headers": {"X-Request-Id": ["%s"]}}\n' \
    "$a2" aaaa1111bbbb2222 "$a4" cccc3333dddd4444 >> "$W/fixture-alt.log"
}

begin "REQ-622 · --caddy는 --grep 없으면 exit 2이고 보내지 않는다(같은 사례의 --grep을 준 것은 exit 0)"
caddy_fixture
run --caddy
need "exit 2" rc_is 2
need "보내지 않는다" no_send
run --caddy --grep 0123456789abcdef
need "--grep을 주면 exit 0" rc_is 0
end

begin "REQ-622 · --caddy는 caddy 서비스를 읽고 IP · User-Agent · 프록시 헤더 값을 가린다(요청 ID는 남는다)"
caddy_fixture
run --caddy --since 10m --grep 0123456789abcdef
need "exit 0" rc_is 0
need "caddy 서비스를 읽는다" has docker-calls "logs --no-color --since 10m caddy"
need "IP 없음" hasnt so "203.0.113.7"
need "XFF 없음" hasnt so "198.51.100.9"
need "X-Real-Ip 없음" hasnt so "198.51.100.10"
need "Forwarded 없음" hasnt so "198.51.100.11"
need "UA 없음" hasnt so "SECRET-UA"
need "IP 칸은 -" has so '"remote_ip":"-"'
need "UA 칸은 -" has so '"User-Agent":["-"]'
need "요청 ID는 남는다(양성 대조)" has so "0123456789abcdef"
need "한 줄만" has se "END matched=1 "
end

begin "REQ-622 · --caddy를 --archive · --coverage와 함께 주면 exit 2이고 보내지 않는다(같은 사례의 --caddy --grep 단독은 exit 0)"
caddy_fixture
run --caddy --grep x --coverage
need "--coverage → exit 2" rc_is 2
run --caddy --grep x --archive
need "--archive → exit 2" rc_is 2
need "보내지 않는다" no_send
run --caddy --grep x
need "단독은 exit 0(양성 대조 — 구현 전엔 모르는 인자로 exit 2)" rc_is 0
end

begin "엣지 · --caddy 원천(docker)이 실패하면 0건이 아니라 exit 1(리뷰 B1 꼴 — sed가 실패를 묻지 않는다)"
caddy_fixture; : > "$W/docker-fail"
run --caddy --grep x
need "exit 1" rc_is 1
need "원천 실패를 알린다" has se "log source failed"
end

begin "엣지 · --caddy는 2000자 뒤의 요청 ID를 보이고, 4000자 넘는 줄은 4000자에서 자른다"
caddy_fixture
run --caddy --grep aaaa1111bbbb2222
need "exit 0" rc_is 0
need "2000자 뒤 요청 ID가 보인다" has so "aaaa1111bbbb2222"
run --caddy --grep cccc3333dddd4444
need "4000자 넘는 줄도 맞는다(grep은 자르기 전)" has se "END matched=1 shown=1 "
need "보이는 줄 ≤ 4000자" maxlen_le so 4000
end

begin "엣지 · --caddy는 docker 표준오류 줄도 가린다(따로 새면 가림을 거치지 않는다)"
caddy_fixture; : > "$W/docker-stderr"
run --caddy --grep 'remote_ip'
need "exit 0" rc_is 0
need "표준오류 줄 IP 없음" hasnt so "203.0.113.99"
need "가린 줄은 나온다(양성 대조)" has so '"remote_ip":"-"'
end

begin "엣지 · --caddy는 쿼리 token · code · state 값을 가린다(Caddy 오류 줄은 site log filter를 안 거친다)"
caddy_fixture
run --caddy --grep 'http[.]log[.]error'
need "exit 0" rc_is 0
need "토큰 값 없음" hasnt so "SECRET-TOK-ERR"
need "token=REDACTED" has so "token=REDACTED"
need "다른 쿼리는 남는다" has so "&x=1"
end

echo
if [ "$FAILED" = 0 ]; then echo "ok — prod-log contract ($N checks)"; exit 0; else echo "SOME FAILED ($N checks)"; exit 1; fi
