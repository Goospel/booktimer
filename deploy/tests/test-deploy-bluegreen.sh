#!/usr/bin/env bash
# Smoke test for deploy-on-ec2.sh blue-green switching (BookTimer, ECS Fargate → EC2 이전).
#
# Invariants this guards (each a distinct real failure):
#   1) blue 실행중  -> green을 띄우고, 헬스 통과 후에야 blue를 제거한다.
#   2) green 실행중 -> blue를 띄운다. 양방향 대칭이 없으면 "두 번째 배포"부터 깨진다
#      (한쪽 방향만 구현하고 통과하는 흔한 버그 — 첫 배포만 검증하면 못 잡는다).
#   3) 아무것도 없음(콜드 스타트) -> blue를 띄우고, 존재하지 않는 상대를 정리하려다 죽지 않는다.
#   4) 헬스체크 실패 -> **새 컨테이너만 제거하고 옛 컨테이너는 살려둔 채** exit 1.
#      가장 중요한 실패경로: 여기서 옛 것을 먼저 내리면 배포 실패가 곧 서비스 전면 중단이 된다.
#   5) 헬스 실패 시 이미지 prune 같은 뒷정리로 넘어가지 않는다(성공 경로 오염 방지).
#   6) 내리는 컨테이너 로그는 stop 뒤 · rm 앞에 보관한다(실패 배포는 rm -sf 앞).
#   7) 보관이 실패해도 배포 판정은 그대로다.
#
# Pure dry-run: DEPLOY_DRYRUN=1 + DEPLOY_FAKE_* 로 실제 docker 호출을 전부 우회한다.

S="deploy/deploy-on-ec2.sh"
FAILED=0

run() {  # $1=running services(공백구분, 빈문자열 가능)  $2=health(ok|fail)  $3=pem(ok|bad, 기본 ok)
         # echoes "<exit>\n<output>"
    local out rc
    out="$(DEPLOY_DRYRUN=1 DEPLOY_FAKE_RUNNING="$1" DEPLOY_FAKE_HEALTH="$2" \
           DEPLOY_FAKE_PEM="${3:-ok}" \
           HEALTH_RETRIES=3 HEALTH_SLEEP=0 bash "$S" 2>&1)"; rc=$?
    printf '%s\n' "$rc"
    printf '%s' "$out"
}

assert_exit() {  # $1=label $2=got $3=want
    if [ "$2" = "$3" ]; then echo "PASS: $1 (exit $2)"; else echo "FAIL: $1 exit=$2 want=$3"; FAILED=1; fi
}
assert_has() {   # $1=label $2=haystack $3=needle
    if printf '%s' "$2" | grep -qF -- "$3"; then echo "PASS: $1"; else echo "FAIL: $1 — missing '$3'"; FAILED=1; fi
}
assert_not() {   # $1=label $2=haystack $3=needle
    if printf '%s' "$2" | grep -qF -- "$3"; then echo "FAIL: $1 — unexpected '$3'"; FAILED=1; else echo "PASS: $1"; fi
}
assert_eq() { if [ "$2" = "$3" ]; then echo "PASS: $1"; else echo "FAIL: $1 — got '$2' want '$3'"; FAILED=1; fi; }

# ── Case 1: blue 실행중 + 헬스 OK → green으로 전환 ──
r="$(run "app-blue" ok)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "blue running + healthy" "$rc" "0"
assert_has  "  starts green"          "$out" "up -d app-green"
# 옛 컨테이너는 graceful(SIGTERM+유예)로 내린다. rm -sf(SIGKILL)로 즉시 죽이면 그 순간
# 처리 중이던 요청이 끊긴다 — 로컬 프로브로 실측한 회귀 지점이다.
assert_has  "  stops old blue gracefully" "$out" "stop -t 30 app-blue"
assert_not  "  does NOT kill old blue"    "$out" "rm -sf app-blue"
assert_not  "  does not remove green"     "$out" "rm -sf app-green"

# ── Case 2: green 실행중 + 헬스 OK → blue로 전환 (양방향 대칭) ──
r="$(run "app-green" ok)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "green running + healthy" "$rc" "0"
assert_has  "  starts blue"           "$out" "up -d app-blue"
assert_has  "  stops old green"       "$out" "stop -t 30 app-green"

# ── Case 3: 콜드 스타트(실행중 없음) → blue 선택 ──
r="$(run "" ok)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "cold start" "$rc" "0"
assert_has  "  starts blue" "$out" "up -d app-blue"

# ── Case 4: 헬스 실패 → 새 것만 버리고 옛 것 유지, 논제로 종료 ──
r="$(run "app-blue" fail)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "health fails" "$rc" "1"
# 새 컨테이너는 트래픽을 받은 적이 없으므로 즉시(-sf) 버려도 안전하다.
assert_has  "  removes the new (failed) green"  "$out" "rm -sf app-green"
# 옛 컨테이너는 어떤 형태로도 건드리면 안 된다 — 그게 지금 서비스 중인 유일한 컨테이너다.
assert_not  "  KEEPS old blue (not stopped)"    "$out" "stop -t 30 app-blue"
assert_not  "  KEEPS old blue (not removed)"    "$out" "rm -f app-blue"
assert_not  "  no image prune on failure"       "$out" "image prune"

# ── Case 5: Caddyfile 반영 — Caddy는 설정을 스스로 다시 읽지 않으므로 배포가 밀어넣어야 한다 ──
# 이게 빠지면 프록시 설정 변경(예: forwarded 헤더 신뢰 경계)이 배포 성공 뒤에도 무반영으로 남는다(T-167).
r="$(run "app-blue caddy" ok)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "caddy 설정 반영 경로" "$rc" "0"
assert_has  "  validates config first"   "$out" "caddy validate"
assert_has  "  applies service definition" "$out" "up -d caddy"
assert_has  "  reloads Caddy config"     "$out" "exec -T caddy caddy reload"
# 셋 다 앱 전환 **앞**이어야 한다 — 여기서 실패하면 앱을 아직 안 건드린 상태로 멈추는 게 안전하다.
assert_has  "  runs before app switch" "$(printf '%s' "$out" | grep -oE 'caddy validate|up -d app-' | head -1)" "caddy validate"
assert_has  "  reloads before app switch" "$(printf '%s' "$out" | grep -oE 'caddy reload|up -d app-' | head -1)" "caddy reload"
# 검증은 **운영과 동일한 마운트**로 해야 마운트 경로 오타까지 잡는다(유일한 입구라 잘못 뜨면 전면 장애).
assert_has  "  validates through the same mount" "$out" "./caddy:/etc/caddy:ro"

# ── Case 6: 헬스는 통과하는데 토스 mTLS 인증서를 못 읽으면 → 전환하지 않는다 ──
# 컨테이너가 비root로 돌고 PEM은 600이라, 소유자가 어긋나면 못 읽는다. 그런데 Spring SSL 번들은
# **지연 생성**이라 앱은 멀쩡히 뜨고 헬스도 초록이다 — 그대로 전환하면 미니앱 로그인만 죽는
# 무성 장애로 서비스된다. 헬스와 **독립된** 게이트가 필요한 이유다(헬스는 ok로 두고 검증).
r="$(run "app-blue" ok bad)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "헬스 OK + 인증서 못 읽음 → 배포 실패" "$rc" "1"
assert_has  "  왜 실패했는지 uid 불일치를 지목한다" "$out" "토스 mTLS 인증서를 못 읽습니다"
assert_has  "  새(실패한) green 만 버린다"          "$out" "rm -sf app-green"
# 여기서도 옛 컨테이너는 무사해야 한다 — 헬스 실패와 같은 롤백 경로로 합류하는지 확인.
assert_not  "  옛 blue 를 내리지 않는다"            "$out" "stop -t 30 app-blue"
assert_not  "  옛 blue 를 지우지 않는다"            "$out" "rm -f app-blue"

# ── Case 7: 인증서를 읽을 수 있으면 평소대로 전환한다(게이트가 항상 막지는 않는다) ──
# Case 6만 있으면 "pem_readable 이 늘 false"인 구현도 통과한다 — 그 공허를 이 케이스가 막는다.
r="$(run "app-blue" ok ok)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "헬스 OK + 인증서 읽힘 → 정상 전환" "$rc" "0"
assert_has  "  옛 blue 를 내린다"                "$out" "stop -t 30 app-blue"

# ── Case 8: 성공 배포는 옛 컨테이너를 내린(stop) 뒤 · 지우기(rm) 전에 로그를 보관한다(REQ-617) ──
# stop 앞이면 graceful 종료 줄이 빠지고, rm 뒤면 로그가 이미 없다.
r="$(run "app-blue" ok)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "REQ-617 · 성공 배포는 stop → 보관 → rm 순서" "$rc" "0"
assert_eq   "  순서" "$(printf '%s' "$out" | grep -oE 'stop -t 30 app-blue|archive app-blue retired|rm -f app-blue' | tr '\n' ',')" \
            "stop -t 30 app-blue,archive app-blue retired,rm -f app-blue,"

# ── Case 9: 실패 배포는 새(실패한) 컨테이너 로그를 지우기 전에 보관한다 — 왜 죽었는지가 거기 있다(REQ-617) ──
r="$(run "app-blue" fail)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "REQ-617 · 실패 배포는 보관 → rm -sf 순서" "$rc" "1"
assert_eq   "  순서" "$(printf '%s' "$out" | grep -oE 'archive app-green failed|rm -sf app-green' | tr '\n' ',')" \
            "archive app-green failed,rm -sf app-green,"
assert_not  "  옛 blue 로그는 건드리지 않는다" "$out" "archive app-blue"

# ── Case 10: 보관이 실패해도 배포 판정은 그대로다(REQ-618) — 보관은 덤이다 ──
r="$(DEPLOY_FAKE_ARCHIVE=fail run "app-blue" ok)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "REQ-618 · 보관이 실패해도 성공 배포는 완료(보관 시도 줄이 있다)" "$rc" "0"
assert_has  "  보관을 시도했다(이 사례가 공허하지 않다)" "$out" "archive app-blue retired"
assert_has  "  실패를 알린다" "$out" "로그 보관 실패"
assert_has  "  옛 blue를 지운다" "$out" "rm -f app-blue"
assert_has  "  완료" "$out" "[deploy] 완료"
r="$(DEPLOY_FAKE_ARCHIVE=fail run "app-blue" fail)"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "REQ-618 · 보관이 실패해도 실패 배포는 exit 1(보관 시도 줄이 있다)" "$rc" "1"
assert_has  "  보관을 시도했다" "$out" "archive app-green failed"
assert_has  "  새 green을 지운다" "$out" "rm -sf app-green"

# ── Case 11: 컨테이너 로그는 gzip 파일로만 간다 — 이 스크립트 출력은 공개 Actions 로그에 실린다(REQ-617, 정적) ──
LOGS_LINES="$(grep -vE '^[[:space:]]*#' "$S" | grep -E '(^|[[:space:](;&|])(dc|docker compose -f "\$COMPOSE_FILE") logs ')"
assert_eq   "REQ-617 · 컨테이너 로그를 읽는 코드 줄은 하나(0이면 아래가 공허)" "$(printf '%s\n' "$LOGS_LINES" | grep -c .)" "1"
assert_has  "  그 줄은 gzip 파일로만 쓴다(파이프 전체 — 중간에 tee 등이 끼면 깨진다)" "$LOGS_LINES" 'logs --no-color "$1" 2>/dev/null | gzip > "$f" )'

echo
if [ "$FAILED" = 0 ]; then echo "ALL PASS"; else echo "SOME FAILED"; fi
exit "$FAILED"
