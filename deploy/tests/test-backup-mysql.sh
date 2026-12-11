#!/usr/bin/env bash
# Smoke test for backup-mysql.sh + the cron entry that actually runs it.
#
# 배경: 이 셋이 **동시에** 깨져 있어서 일일 백업이 엿새 동안 S3에 0건을 남겼다.
# 게다가 1)이 로그 파일 생성 자체를 막아 실패 흔적조차 안 남았다 — 그래서 무성 실패였다.
# 각 단언은 그중 하나의 실제 실패에 대응한다.
#
#   1) cron 잡이 root로 돈다.
#      ec2-user면: /var/log/ 에 로그를 못 만들어 리다이렉트에서 죽고(스크립트 실행조차 안 됨),
#      root:600 인 .env 도 못 읽어 DB 비밀번호 조회가 실패한다. 한 단어가 두 실패를 만들었다.
#   2) BACKUP_BUCKET 이 없어도 계정 ID에서 버킷을 유도한다.
#      실패 시: 스크립트가 BUCKET 대입행에서 즉시 종료 → 백업이 영영 안 만들어진다.
#   3) BACKUP_BUCKET 을 명시하면 그쪽을 쓴다(오버라이드 보존 — 복구 리허설용 임시 버킷 등).
#
# Pure dry-run: BACKUP_DRYRUN=1 + PATH 앞의 aws 스텁으로 실제 AWS/docker 호출을 전부 우회한다.

S="deploy/backup-mysql.sh"
B="deploy/bootstrap-ec2.sh"
FAILED=0

STUB="$(mktemp -d)"
trap 'rm -rf "$STUB"' EXIT
cat > "$STUB/aws" <<'STUBEOF'
#!/usr/bin/env bash
case "$*" in
    *get-caller-identity*) echo "111122223333" ;;
    *) echo "STUB-AWS $*" ;;
esac
STUBEOF
chmod +x "$STUB/aws"

run() {  # $1=BACKUP_BUCKET(빈문자열이면 미설정) ; echoes "<exit>\n<output>"
    local out rc
    if [ -n "$1" ]; then
        out="$(PATH="$STUB:$PATH" BACKUP_DRYRUN=1 BACKUP_BUCKET="$1" bash "$S" 2>&1)"; rc=$?
    else
        out="$(PATH="$STUB:$PATH" BACKUP_DRYRUN=1 bash "$S" 2>&1)"; rc=$?
    fi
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
assert_re() {    # $1=label $2=haystack $3=ERE (부분일치 오탐을 가르려면 고정문자열로 부족하다)
    if printf '%s' "$2" | grep -qE -- "$3"; then echo "PASS: $1"; else echo "FAIL: $1 — no match /$3/"; FAILED=1; fi
}

# ── Case 1: cron 잡이 root로 돈다 (정적 검사 — 환경 권한은 단위테스트로 재현 불가) ──
cron_line="$(grep -E '^[0-9*]' "$B" | grep 'backup-mysql.sh' || true)"
assert_has "cron entry exists"        "$cron_line" "backup-mysql.sh"
assert_has "  runs as root"           "$cron_line" " root "
assert_not "  NOT as ec2-user"        "$cron_line" "ec2-user"

# ── Case 2: BACKUP_BUCKET 미설정 → 계정 ID에서 유도, 죽지 않는다 ──
r="$(run "")"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "no BACKUP_BUCKET → derives default" "$rc" "0"
assert_has  "  targets booktimer-ops-<account>"  "$out" "s3://booktimer-ops-111122223333/mysql/"
assert_not  "  does not demand the env var"      "$out" "BACKUP_BUCKET 환경변수가 필요"

# ── Case 3: BACKUP_BUCKET 명시 → 오버라이드 보존 ──
r="$(run "my-restore-rehearsal")"; rc="${r%%$'\n'*}"; out="${r#*$'\n'}"
assert_exit "explicit BACKUP_BUCKET honored" "$rc" "0"
assert_has  "  targets the given bucket"     "$out" "s3://my-restore-rehearsal/mysql/"

# ── Case 4: 세션 테이블은 데이터만 빼고 스키마는 남긴다 (정적 검사 — dry-run은 덤프 전에 끝난다) ──
# 데이터를 안 빼면 백업의 ~95%가 휘발성 세션이고, 구조까지 빼면 복원 시 flyway_schema_history와
# 어긋나 앱이 세션 테이블 부재로 기동 실패한다. 그래서 두 방향을 다 못박는다.
src="$(cat "$S")"
assert_re  "SPRING_SESSION 데이터 제외"        "$src" '--ignore-table=booktimer\.SPRING_SESSION([^_]|$)'
assert_has "SPRING_SESSION_ATTRIBUTES 데이터 제외" "$src" "--ignore-table=booktimer.SPRING_SESSION_ATTRIBUTES"
assert_has "  세션 스키마는 보존(--no-data)"      "$src" "--no-data booktimer SPRING_SESSION SPRING_SESSION_ATTRIBUTES"

# ── Case 5: 필기 사진(BLOB)을 바이트 그대로 — --hex-blob · 임시파일은 디스크(/var/tmp) (정적 검사) ──
# 주석 줄에 같은 낱말이 있으므로 dump 명령 줄·대입 줄에 앵커한다(grep -F 부분일치는 주석에 걸려 공허하다).
assert_re  "BLOB은 16진으로(--hex-blob)"     "$src" '^[[:space:]]*dump [^#]*--hex-blob'
assert_re  "  임시파일은 /var/tmp"            "$src" '^TMP="/var/tmp/'
assert_not "  /tmp(tmpfs일 수 있다)가 아니다" "$src" 'TMP="/tmp/'

# ── Case 6: 운영 MySQL은 바이너리 로그를 끈다 (정적 검사 — 설계 D7) ──
# 켜 두면 사진 바이트가 binlog에 30일 쌓여 상한이 디스크를 못 묶는다. compose 주석이 아니라 command 목록 항목에 앵커한다.
compose="$(cat deploy/compose.prod.yaml)"
assert_re  "운영 MySQL binlog 끔(--disable-log-bin)" "$compose" '^[[:space:]]*- --disable-log-bin[[:space:]]*$'

# ── Case 7: 매일 백업이 배포 로그 보관본을 7일 지나면 지운다(REQ-618) ──
# 경계를 시각으로 못 박는다: 6일 23시간은 남고 7일 1시간은 지운다(-mtime +7이면 8일까지 남고, +5면 6일 23시간도 지운다). 다른 파일은 안 건드린다.
D="$STUB/case7"; mkdir -p "$D/logs"; cp "$S" "$D/"
now="$(date +%s)"
touch -d "@$((now - 7*86400 - 3600))" "$D/logs/old.log.gz"
touch -d "@$((now - 7*86400 + 3600))" "$D/logs/young.log.gz"
touch -d "@$((now - 30*86400))"       "$D/logs/keep.txt"
PATH="$STUB:$PATH" BACKUP_DRYRUN=1 bash "$D/backup-mysql.sh" >/dev/null 2>&1
left="$(ls "$D/logs")"
assert_not "REQ-618 · 7일 1시간 된 보관본은 지운다"      "$left" "old.log.gz"
assert_has "  6일 23시간 된 보관본은 남긴다(양성 대조)"   "$left" "young.log.gz"
assert_has "  .log.gz가 아닌 파일은 안 건드린다"          "$left" "keep.txt"
# aws 줄이 죽어도(T-138) 지우기는 한다 — 정리 줄이 aws 줄 뒤로 가면 여기서 깨진다.
mkdir -p "$STUB/awsdead"; printf '#!/usr/bin/env bash\nexit 255\n' > "$STUB/awsdead/aws"; chmod +x "$STUB/awsdead/aws"
touch -d "@$((now - 7*86400 - 3600))" "$D/logs/old.log.gz"
PATH="$STUB/awsdead:$PATH" BACKUP_DRYRUN=1 bash "$D/backup-mysql.sh" >/dev/null 2>&1
assert_not "  aws가 exit 255여도 7일 1시간 된 보관본은 지운다" "$(ls "$D/logs")" "old.log.gz"

# ── Case 8: 7일은 세 곳이 같이 움직인다 — 배포 · 매일 정리 줄과 처리방침 5절(REQ-618 · 650, 정적) ──
L='find logs -name '"'"'*.log.gz'"'"' -mtime +6 -delete'
assert_exit "REQ-618 · 매일 정리 줄은 하나(개수)" "$(grep -cF -- "$L" "$S")" "1"
assert_exit "  배포 정리 줄도 하나(개수)"        "$(grep -cF -- "$L" deploy/deploy-on-ec2.sh)" "1"
assert_has  "  처리방침 5절이 같은 기간을 말한다" "$(cat src/main/resources/templates/privacy.html)" "<strong>7일이 지나면</strong>"

echo
if [ "$FAILED" = 0 ]; then echo "ALL PASS"; else echo "SOME FAILED"; fi
exit "$FAILED"
