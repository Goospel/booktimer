# AWS 배포 가이드 — Lightsail 단일 서버 (현행)

> BookTimer 운영 배포의 **현행 정본**. 파일 이름(`deploy-ec2.md` · `deploy-on-ec2.sh` · `bootstrap-ec2.sh`)과
> secret `EC2_INSTANCE_ID` · 환경변수 `BOOKTIMER_EC2_INSTANCE` · 워크플로 이름 「Deploy to EC2」는 EC2 시절 그대로다 —
> 이름만 옛것이고 가리키는 것은 아래 Lightsail 서버다. 구 아키텍처(ECS Fargate + ALB + RDS)는 [deploy-aws.md](deploy-aws.md)(역사).

## ① 아키텍처

```
인터넷 → 고정 IP booktimer-ip → [ Lightsail booktimer-prod (2GB, AL2023, IPv4 전용) ]
                                  └ Caddy 2      : 443 TLS(Let's Encrypt 자동) + 호스트 정규화 301
                                  │   └ reverse_proxy app-blue:8080 app-green:8080  (active health check)
                                  └ app-blue | app-green : Spring Boot (한 번에 하나만 실행)
                                  └ mysql:8.4   : 인스턴스 디스크의 도커 볼륨 (binlog 꺼짐)
                                  └ cron 03:00 KST : mysqldump → S3
```

- **서버**: Lightsail 인스턴스 `booktimer-prod`(번들 `small_3_0` — 2GB · 60GB · 전송 3TB · IPv4 포함 월 $12).
  Lightsail엔 IAM 인스턴스 역할이 없어 서버를 **SSM 하이브리드 노드**(`mi-06228272d32560dce`)로 등록해 AWS 자격을 받는다.
- **시크릿**: SSM Parameter Store `/booktimer/*` → `render-env.sh`가 배포 때마다 `.env` 생성
- **배포**: GitHub Actions(OIDC) → SSM Run Command → `deploy-on-ec2.sh` (SSH 키 없음)
- **무중단**: Caddy가 두 upstream을 헬스체크로 지켜본다. 배포 시 Caddy 설정을 건드리지 않는다.
- **감시**: `.github/workflows/uptime.yml` — 서비스 헬스 · 책 검색 · Claude 키 · **백업 신선도**(서버 밖에서 · 메일 알림)

## ② 파일

| 파일 | 역할 |
|---|---|
| `deploy/compose.prod.yaml` | 운영 스택 전체 (루트 `compose.yaml`은 로컬 개발용) |
| `deploy/caddy/Caddyfile` | TLS·라우팅·301·forwarded 헤더 신뢰 경계 (테스트: `deploy/tests/test-caddy-forwarded.sh`) · 로그 가림 — 쿼리 `token`·`code`·`state` 값과 `Referer` 헤더 · 클라이언트가 보낸 `X-Request-Id`를 접근 줄과 기본 로거 줄(Caddy가 낸 5xx 오류 줄 · 응답 중단 줄)에서 함께 지운다. 칸은 맨 위 스니펫 `(redact_request)` 한 곳, 전역 `log default`의 이름은 바꾸지 않는다 (테스트: `deploy/tests/test-caddy-log.sh`). ⚠️ **디렉터리(`deploy/caddy/`)째 마운트한다** — 파일 하나를 마운트하면 배포의 rename 교체가 컨테이너에 반영되지 않아 설정 변경이 조용히 죽는다(T-167) |
| `deploy/deploy-on-ec2.sh` | blue-green 전환 · 내리는 앱 컨테이너 로그를 `logs/`에 보관(7일) (테스트: `deploy/tests/test-deploy-bluegreen.sh` — CI) |
| `deploy/render-env.sh` | SSM → `.env`. **SSM 이름 ↔ 앱 환경변수 매핑의 단일 출처** |
| `deploy/bootstrap-ec2.sh` | 최초 1회 셋업 (docker·스왑·로그로테이션·cron) — 멱등 |
| `deploy/backup-mysql.sh` | 일일 백업 · 7일 지난 배포 로그 보관본 정리 (테스트: `test-backup-mysql.sh` · `test-backup-restore.sh`) |
| `deploy/health-probe.sh` | uptime 감시가 부르는 판정기 (테스트: `test-health-probe.sh`) |
| `.claude/scripts/prod-db-query.sh` | 운영 DB 읽기 전용 조회(PC → Run Command). 기본 대상 = 위 `mi-` 노드 |
| `.claude/scripts/prod-log.sh` | 운영 앱 로그 꺼내기(PC → Run Command · 기본 = WARN·ERROR·예외 첫 줄 · --tail 0 개수만 · --coverage 로그 범위 · `--archive` 배포 보관본 · `--caddy` 접근 줄(IP · UA 가림)). 시험 test-prod-log.sh(CI) |

## ③ 배포 경로와 자격

| 누가 | 자격 | 권한 |
|---|---|---|
| GitHub 배포 잡 | 역할 `githubActionsDeployRole`(OIDC) · 인라인 `booktimer-ec2-deploy` | SendCommand 대상 = `managed-instance/mi-06228272d32560dce` + `document/AWS-RunShellScript` · S3 버킷 Put·Get·Delete·List. 인라인 `booktimer-deploy`는 ECR 올리기(이미지 push)만 남겼다(ECS 시절 문장은 2026-12-05 삭제) |
| 서버(배포 스크립트 · `render-env.sh` · ECR 로그인 · cron 백업) | 서비스 역할 `booktimerLightsailSsmRole` = `AmazonSSMManagedInstanceCore` + 인라인 `booktimer-node-inline`(EcrPull · SsmBooktimerParams · BackupAndDeployAssets — 옛 EC2 역할(2026-12-05 삭제)에서 옮겨 온 세 문장) | 아래 주의 |
| uptime 백업 감시 잡 | 역할 `booktimerBackupWatchRole`(OIDC) · 인라인 `list-mysql-backups` | 버킷 `s3:ListBucket`(`mysql/*` 접두어만) — 읽기 전용 |
| 앱 컨테이너 | 없음 | AWS SDK를 쓰지 않는다 — 메일은 SMTP, 사진은 MySQL |

- 서버의 자격은 **SSM 에이전트가 `/root/.aws/credentials`(기본 프로필)에 넣고 갱신한다.** 그래서 Run Command(root)와 cron 같은 빈 환경이 같은 자격을 쓴다(이전 때 둘 다 실측). 에이전트가 멈추면 배포와 백업이 **함께** 멈춘다 — ⑧.
- ⚠️ `ssm:GetParametersByPath`는 **경로 리소스 자체**에도 권한이 필요하다. Resource에 `parameter/booktimer`와 `parameter/booktimer/*`를 **둘 다** 넣어야 한다 — `/*`만 주면 `AccessDenied`로 `render-env.sh`가 전량 실패한다(EC2 구축 때 실제로 겪음).
- 배포 명령은 첫 aws 호출 전에 `AWS_REGION`을 정한다(`deploy.yml`) — 하이브리드 노드엔 EC2 메타데이터의 리전 단서가 없다.

### 배포 역할 신뢰 정책 — OIDC `sub` 두 형식

GitHub이 OIDC 토큰의 `sub` 클레임을 **숫자 ID가 박힌 형식**으로 바꾸는 중이다. 같은 계정인데 레포마다 다르다(facefit 레포에서 실측 2026-09-01 — `repo:Goospel@80618017/facefit@1350348409:ref:refs/heads/main`):

| 형식 | 예 |
|---|---|
| 옛 형식 | `repo:Goospel/booktimer:ref:refs/heads/main` |
| 새 형식 | `repo:Goospel@80618017/<레포>@<레포 숫자 ID>:ref:refs/heads/main` |

`githubActionsDeployRole`의 trust는 `sub`를 **배열로 두 형식 다** 허용한다(`repo:Goospel/booktimer:*` · `repo:Goospel@80618017/booktimer@1255049392:*`).
백업 감시 역할 `booktimerBackupWatchRole`도 같은 두 형식이되 **main만** 믿는다(`…:ref:refs/heads/main`) — 그래서 브랜치에서는 그 잡을 시험할 수 없다.
GitHub을 믿는 역할을 새로 만들 땐 같은 꼴로 만든다 — 옛 형식만 두면 GitHub이 이 레포를 새 형식으로 바꾸는 날 그 역할이 통째로 멈춘다.
⚠️ `GitHubActions-MoodiaryFrontend-S3Sync` 역할은 아직 옛 형식만 믿는다(같은 위험 · 이 레포 밖).

증상: 오류가 `Not authorized to perform sts:AssumeRoleWithWebIdentity`뿐이라 **어느 조건이 틀렸는지 안 알려 준다**(열거 방지).
추측하지 말고 **CloudTrail Event history에서 실패한 `AssumeRoleWithWebIdentity` 이벤트의 `userIdentity.userName`**을 읽는다 — 실제 `sub`가 그대로 찍혀 있다.

## ④ 비상 접속

- 평소 명령은 **Run Command**다(`AWS-RunShellScript` · root · 표준출력은 앞 24,000자만 돌아온다 — 시끄러운 명령은 서버 로그 파일로 돌린다). 원격 스크립트 본문에 비밀값을 넣지 않는다 — Run Command 기록에 남는다.
- SSM이 안 될 때(노드 Offline · 에이전트 멈춤): **Lightsail 콘솔 → `booktimer-prod` → 「SSH를 사용하여 연결」(브라우저 SSH).**
  방화벽의 22번은 `lightsail-connect` 별칭에만 열려 있어 이 길만 된다(인터넷에는 닫혀 있다).
- 브라우저 SSH까지 안 되면 콘솔 「네트워킹」에서 22를 잠시 내 IP에만 열고 `ssh -i <키파일> ec2-user@52.78.251.218`로 붙는다. 키는 리전 기본 키 페어다(Lightsail 콘솔 → 계정 → SSH 키에서 받는다 — 비밀 파일이라 레포에 두지 않는다). 끝나면 `lightsail-connect`만 남긴다.
- ⚠️ **Session Manager는 쓰지 않는다** — 하이브리드 노드의 Session Manager는 advanced 티어(노드당 시간 과금)에서만 된다. 활성화는 standard 티어(요금 0)다. 티어를 올리지 않는다.

### 운영 로그 — 어디에 있고 어떻게 꺼내나

- **어디**: 앱 = 컨테이너 json-file(10m×3 — `bootstrap-ec2.sh`) · 배포가 컨테이너를 내릴 때(성공 = 옛 색 · 실패 = 새 색) `/opt/booktimer/logs/<UTC>-<서비스>-<retired|failed>.log.gz`로 남기고 7일 지나면 지운다(배포 때 · 매일 백업 cron). Caddy = caddy 컨테이너 json-file · 크기로만 돈다(배포마다 다시 만들지 않는다).
- **어떻게**(`.claude/scripts/prod-log.sh` — 원격에서 gzip+base64로 싸서 한글 · CRLF가 깨지지 않는다):
  - `bash .claude/scripts/prod-log.sh --since 15m --tail 0` — 줄 없이 개수만(stderr `END matched=N shown=0 scanned=M`).
  - `bash .claude/scripts/prod-log.sh --since 24h --grep '일반 책 뉴스' --tail 3` — 개인정보 칸이 없는 고정 꼴 줄.
  - `bash .claude/scripts/prod-log.sh --coverage` — 서비스마다 컨테이너 생성 시각 · 가장 오래된 줄 시각 · 로그 바이트(내용 없음).
  - `bash .claude/scripts/prod-log.sh --archive` — 보관본 목록(이름 · 크기 · 시각, 내용 없음).
  - `bash .claude/scripts/prod-log.sh --archive <이름> --tail 0` — 그 보관본의 기본 필터 개수(줄 내용은 사용자 확인 뒤).
  - `bash .claude/scripts/prod-log.sh --caddy --since 10m --grep '<요청ID>' --tail 0` — Caddy 접근 줄(원격에서 IP · User-Agent를 `-`로 가림 · 쿼리 `token` · `code` · `state` 값도 가림(오류 줄 대비), `--grep` 필수). 처음 쓰기 전에 `--coverage`의 caddy `oldest=`가 2026-12-10 이후인지 본다 — W-1 배포(2026-12-09) 앞 줄에는 토큰이 남아 있을 수 있다.
  - 「응답이 잘렸다」(Run Command 24,000자)면 `--since` · `--grep` · `--tail`로 좁힌다.
- **하지 말 것**(스크립트 머리 주석 규칙 그대로):
  - `--grep`에 이메일 · 토큰 · 비밀을 넣지 않는다 — base64로 싸도 원격 명령이 Run Command 기록에 30일 남는다.
  - Actions에서 부르지 않는다 — 공개 레포라 로그가 공개된다. 꺼낸 출력의 줄 내용을 PR · 이슈 · 커밋에 붙이지 않는다(`END` 개수 · `--coverage` 시각 · 바이트는 원장에 적어도 된다).
  - 줄 내용(이용자 개인정보가 실릴 수 있다)을 Claude 대화로 꺼내는 것은 사용자 확인 뒤에만 — 처리방침의 국외 이전 고지 범위 밖이다(설계 2026-12-09 Q4가 풀릴 때까지). `--tail 0`(개수만) · `--coverage` · 개인정보 칸이 없는 고정 꼴 줄(`일반 책 뉴스` · `toss-auth fail` · `Started BooktimerApplication`)은 된다.
  - `--archive <이름>`의 줄 내용도 사용자 확인 뒤에만 Claude 대화로 꺼낸다(개수 `--tail 0` · `--archive` 목록 · 고정 꼴 줄은 된다).
  - 실패 배포 보관본(`…-failed.log.gz`)은 기동 실패 출력이라 설정 값이 찍혔을 수 있다 — 줄 내용은 확인 뒤.
  - `--caddy`의 줄 내용도 사용자 확인 뒤에만 Claude 대화로 꺼낸다(개수 `--tail 0`은 된다). IP · UA 가림은 블랙리스트라 가린 줄도 내용이다.

## ⑤ 재등록 — 노드가 Offline에서 안 돌아올 때

1. 브라우저 SSH로 `sudo tail -50 /var/log/amazon/ssm/amazon-ssm-agent.log` — 지문(하드웨어 정보 변화) · 자격 만료 오류인지 본다. 단순 재시작(`sudo systemctl restart amazon-ssm-agent`)으로 돌아오면 여기서 끝.
2. **활성화는 사용자가 만든다**(활성화 코드는 비밀값 · 2시간 · 1회용 — Claude가 다루지 않는다). 사용자 터미널(Git Bash) 한 줄:
   ```bash
   aws ssm create-activation --profile booktimer --region ap-northeast-2 --default-instance-name booktimer-prod --iam-role booktimerLightsailSsmRole --registration-limit 1 --expiration-date "$(date -u -d '+2 hours' +%Y-%m-%dT%H:%M:%SZ)" --tags Key=project,Value=booktimer --query '[ActivationId,ActivationCode]' --output text | awk '{print "sudo amazon-ssm-agent -register -id \"" $1 "\" -code \"" $2 "\" -region ap-northeast-2"}'
   ```
3. 브라우저 SSH에서 차례로:
   ```bash
   sudo systemctl stop amazon-ssm-agent
   # ↓ 2에서 찍힌 한 줄 (확인을 물으면 y)
   sudo amazon-ssm-agent -fingerprint -similarityThreshold 1
   sudo systemctl enable --now amazon-ssm-agent
   ```
4. PC: `aws ssm describe-instance-information --filters Key=ResourceType,Values=ManagedInstance --query 'InstanceInformationList[].[InstanceId,PingStatus,Name]' --output text --profile booktimer` → `mi-… Online booktimer-prod`.
5. **노드 ID가 바뀌었으면 세 곳을 고친다** — 하나라도 빠지면 배포나 운영 조회가 꺼진 노드를 부른다:
   - secret `EC2_INSTANCE_ID` ← 새 `mi-…` (`gh secret set EC2_INSTANCE_ID --body <새 ID>`)
   - 배포 역할 인라인 `booktimer-ec2-deploy`의 SendCommand Resource `managed-instance/<새 ID>`
   - `.claude/scripts/prod-db-query.sh` · `prod-unlink-log.sh` · `prod-log.sh`의 기본값(PR) — 그리고 이 문서 ①·③·⑦의 ID
6. 옛 노드 등록은 콘솔(Systems Manager → 플릿 관리자)에서 등록 해제한다.

서버를 통째로 새로 세워야 하면(스냅샷 → 큰 번들 등) 2026-12 이전 때 밟은 순서를 그대로 따른다: 인스턴스(`--ip-address-type ipv4`) → 고정 IP `booktimer-ip`를 옮겨 단다(DNS 그대로) → 방화벽(80·443 공개 · 22는 `lightsail-connect`) → 위 2~5 → Run Command로 `bootstrap-ec2.sh` → ⑥ 복구 → `deploy-on-ec2.sh`. 고정 IP는 떼어 두지 않는다(과금 · 재사용).

## ⑥ 백업 · 전체 복구

- **백업**: cron `/etc/cron.d/booktimer-backup`이 매일 18:00 UTC(03:00 KST) `backup-mysql.sh` → `s3://booktimer-ops-459338751419/mysql/booktimer-<UTC시각>.sql.gz`. 보존은 버킷 수명 규칙 `expire-mysql-backups-7d`(7일 — 이 버킷의 유일한 규칙. `put-bucket-lifecycle-configuration`은 **전체 교체**라 규칙을 더할 땐 기존 것과 합쳐서 넣는다).
- 덤프는 `booktimer` DB 하나 · `--single-transaction --hex-blob`. 세션 표(`SPRING_SESSION`·`SPRING_SESSION_ATTRIBUTES`)는 **구조만** 들어 있다 — 복구하면 웹 사용자는 다시 로그인한다(앱 토큰 `api_token`은 들어 있어 앱 로그인은 유지).
- **감시**: uptime `backup` 잡이 최신 백업 나이가 26시간 이상이면 빨개진다(메일). 수동 확인: `gh workflow run uptime.yml --ref main`(한도를 일부러 0으로: `-f backup_max_age_h=0` — 알림 경로 음성 대조).
- binlog가 꺼져 있어 **복구 입도는 최대 24시간**이다(마지막 백업 이후 쓰기는 잃는다).

**전체 복구 순서**(Run Command 한 번에 DROP까지 가므로 멈춤은 사람이 아니라 스크립트의 가드가 한다):

1. 앱을 멈춘다 — 앱이 쓰는 중에 갈아끼우지 않는다. `docker compose -f compose.prod.yaml stop app-blue app-green`. **`rm`하지 않는다**(되돌릴 대상이 사라진다 — 아래 ⚠️).
2~4. 앱 0 확인 → 백업 파일이 온전한지 → `DROP` → 적재. 아래를 Run Command 한 번으로 보낸다(`F`만 고른 파일 이름으로 바꾼다). 가드가 하나라도 걸리면 DROP 전에 멈춘다:
   ```bash
   set -euo pipefail
   cd /opt/booktimer
   R=ap-northeast-2; B=s3://booktimer-ops-459338751419
   F="<booktimer-YYYYMMDDTHHMMSSZ.sql.gz>"
   RP="$(grep -m1 '^MYSQL_ROOT_PASSWORD=' .env | cut -d= -f2-)"   # 화면에 찍지 않는다
   # 실행 중인 것만 센다 — 1에서 stop만 한 앱 컨테이너는 남아 있어도 된다.
   # 목록을 먼저 변수로 받고 그 목록에 mysql이 있을 때만 「앱 0」을 믿는다(ps가 실패해도 grep -c는 0을 찍는다).
   RUN="$(docker compose -f compose.prod.yaml ps --services --filter status=running)"
   printf '%s\n' "$RUN" | grep -qx mysql || { echo 'STOP: 실행 목록에 mysql 없음 — DROP 하지 않는다'; exit 1; }
   NA="$(printf '%s\n' "$RUN" | grep -c '^app-' || true)"
   D="$(aws s3 cp "$B/mysql/$F" - --region $R | gunzip | tail -1 | grep -c '^-- Dump completed' || true)"
   echo "APPS_RUNNING=$NA MYSQL=1 DONE=$D"
   [ "$NA" = 0 ] && [ "$D" = 1 ] || { echo 'STOP: 앱이 돌거나 덤프가 온전하지 않다 — DROP 하지 않는다'; exit 1; }
   docker compose -f compose.prod.yaml exec -T mysql mysql -uroot -p"$RP" -e 'DROP DATABASE booktimer'
   aws s3 cp "$B/mysql/$F" - --region $R | gunzip | docker compose -f compose.prod.yaml exec -T mysql mysql -uroot -p"$RP"
   echo LOAD_OK
   ```
   통과 표지: `APPS_RUNNING=0 MYSQL=1 DONE=1` 뒤 `LOAD_OK`. 적재가 중간에 실패해도 다시 같은 스크립트를 돌리면 된다(다시 DROP한다).
5. **MySQL을 새로 만든 서버라면 앱 DB 계정을 만든다**(T-137 — `mysqldump`는 계정 `mysql.user`를 옮기지 않는다. 빼면 앱이 DB 접속에 실패해 기동하지 못한다. 기존 MySQL에 다시 적재하는 경우는 DROP 뒤에도 권한이 남아 있어 필요 없다):
   ```bash
   U="$(grep -m1 '^SPRING_DATASOURCE_USERNAME=' .env | cut -d= -f2-)"; P="$(grep -m1 '^SPRING_DATASOURCE_PASSWORD=' .env | cut -d= -f2-)"
   docker compose -f compose.prod.yaml exec -T mysql mysql -uroot -p"$RP" -e "CREATE USER IF NOT EXISTS '$U'@'%' IDENTIFIED BY '$P'; GRANT ALL PRIVILEGES ON booktimer.* TO '$U'@'%'; FLUSH PRIVILEGES;"
   ```
6. `export AWS_REGION=ap-northeast-2 && ./deploy-on-ec2.sh` → `[deploy] 완료` · `https://booktimer.app/actuator/health` → `{"status":"UP"}`.
7. 표 수 · 행 수 대조가 필요하면 `prod-db-query.sh`로 원본과 비교한다(이전 때 쓴 표 목록 · `COUNT(*)` · `CRC32` 합 대조 — 두 결과가 다 비어도 diff는 통과하니 표 수가 0보다 큰지 함께 본다).

> ⚠️ **재배포 전에 기존 앱 컨테이너를 `rm` 하지 말 것.** blue-green의 안전망("헬스 실패 시 옛 컨테이너 유지")은
> 옛 컨테이너가 남아 있어야 작동한다. 미리 지우면 새 컨테이너가 실패했을 때 **되돌아갈 대상이 없어 서비스가
> 완전히 내려간다** — 2026-07 이관에서 앱 계정(5번)을 빠뜨린 채 컨테이너를 먼저 지워 수 분간 503이 났다.
> 환경변수만 바뀐 경우 compose가 알아서 재생성하므로 `rm`은 불필요하다.

> ⚠️ **백업 확인이 먼저다.** 되돌릴 수 없는 정리 전에는 백업 객체가 실제로 있는지 `aws s3 ls`로 눈으로 본다 —
> 「cron이 걸려 있다」는 근거가 못 된다(T-138 — 엿새간 0건이었다).

## ⑦ 자원

| 리소스 | 식별자 |
|---|---|
| Lightsail 인스턴스 | `booktimer-prod` — `small_3_0`(2GB) · AL2023 · IPv4 전용 · `ap-northeast-2a` |
| 고정 IP | `booktimer-ip` = `52.78.251.218` |
| 방화벽 | 80·443 = `0.0.0.0/0` · 22 = `lightsail-connect`만 |
| SSM 하이브리드 노드 | `mi-06228272d32560dce` (활성화 티어 standard) |
| IAM | 서비스 역할 `booktimerLightsailSsmRole` · 배포 역할 `githubActionsDeployRole` · 백업 감시 역할 `booktimerBackupWatchRole` |
| GitHub secret | `EC2_INSTANCE_ID`(= 위 `mi-`) · `AWS_DEPLOY_ROLE_ARN` · `AWS_BACKUP_WATCH_ROLE_ARN` · `AWS_REGION` · `ECR_REPOSITORY` |
| S3 | `booktimer-ops-459338751419` — `deploy/` 배포 자산 · `mysql/` 백업 7일(이 둘뿐이다) |
| ECR | `booktimer`(`:latest` — `render-env.sh`의 `BOOKTIMER_IMAGE`) |
| Route 53 | `.app` `Z0795663J1W7C48SU27B`(`booktimer.app` · `www`) · `.click` `Z0571153WI2EVDRD8ZTY`(`booktimer.click` · `www`) — A 4개 · TTL 60 · 값 고정 IP |
| SSM 파라미터 | `/booktimer/*` |

⚠️ 같은 계정 Lightsail에 `symposium`(고정 IP `symposium-ip`)이 있다 — 이 서비스와 무관하다. Lightsail 명령엔 늘 인스턴스 이름을 쓰고, 지우는 명령 앞에서는 `get-instances`로 이름을 다시 읽는다.

> ⚠️ **AWS CLI를 이 PC에서 쓸 때는 T-136**(cp949 인코딩)을 먼저 볼 것 — Git Bash + `PYTHONUTF8=1
> LC_ALL=C.UTF-8`, 입력 JSON은 ASCII, 경로는 `file://C:/...`. 안 지키면 명령은 성공하는데
> 결과를 못 읽거나 입력이 거부된다. `/`로 시작하는 인자(`/booktimer` 등)엔 `MSYS_NO_PATHCONV=1`(T-155).

## ⑧ 알려진 한계

- **단일 장애점**: 서버가 죽으면 서비스가 내려간다. 의도적 트레이드오프 — HA를 복원하려면 서버 2대 + 로드밸런서가 필요해 이전 비용으로 돌아간다.
- **알람이 없다**: CloudWatch · Lightsail 지표 알람 0개. 감시는 `uptime.yml`뿐인데 GitHub 스케줄이 정시를 보장하지 않아(`*/10`인데 실측 4~19시간 간격) 「몇 시간 안 감지」다.
- **에이전트 동면**: SSM 에이전트가 자격 갱신을 멈추면(하드웨어 지문 변화 등) 배포와 백업이 **함께** 조용히 멈춘다. 백업은 uptime `backup` 잡이 하루 반 안에 잡지만, 배포는 다음 머지에야 드러난다(서버 배포가 보름씩 없기도 하다). 이전 리허설에서 재부팅 · 정지→시작 둘 다 자격이 살아남는 것을 쟀다 — 그래도 Offline이면 ⑤.
- **배포 시 in-flight 1건**: 옛 컨테이너를 내리는 순간 처리 중이던 요청 1건 정도가 끊길 수 있다
  (로컬 150요청 프로브 실측). 이미 서버에 도달한 요청이라 재시도로 못 막는다.
  0건으로 만들려면 Caddy admin API로 "먼저 빼고 나중에 죽이는" 순서가 필요한데, 복잡도 대비
  이득이 작다고 판단해 채택하지 않았다.
- **백업은 논리 덤프뿐**: 복구 입도는 최대 24시간(⑥). 세션 데이터는 백업에 없다.
- **번들을 제자리에서 키울 수 없다**: 스냅샷 → 큰 번들로 새로 만들기 → 고정 IP를 옮겨 단다(DNS 그대로) → 노드 재등록(⑤).
- **앱 로그는 배포 때 보관한다**: 내리는 컨테이너(실패 배포는 새 컨테이너) 로그를 logs/에 gzip으로 남기고 7일 지나면 지운다 — 꺼내기는 prod-log.sh --archive.
- **Caddy 로그는 크기로만 돈다**: 며칠치가 남았는지는 prod-log.sh --coverage.

## ⑨ 이력

2026-07 크레딧 고갈로 실사용 원가(월 ~$100)가 드러나 ECS Fargate + ALB + RDS에서 EC2 t3.small 단일 인스턴스로 옮겼다(2026-07-28 컷오버 · 2026-08-03 구 자원 삭제 — RDS 최종 스냅샷 `booktimer-db-final-20260803` 보존(2026-12-05 삭제), 월 ~$30).
2026-12 실청구 월 ~$30에 CPU 평균 2.1%라 EC2에서 Lightsail 서울 2GB로 다시 옮겼다(월 약 $15) — 2026-12-04 15:11~15:17 KST 전환(다운타임 약 6분 · 행 수 · 체크섬 대조 일치). 배포 경로(OIDC → SSM Run Command)는 그대로 두고 서버를 하이브리드 노드로 등록했다.
2026-12-05 옛 자원을 전부 정리했다 — 원래 7일 두려던 롤백 기간을 사용자 결정으로 하루로 줄였다. 옛 EC2 `i-07a649585c25707a3`(EBS 함께) 종료 · EIP `15.165.95.129` 해제 · 옛 EC2 역할 · 프로필 · 보안그룹 삭제 · 배포 정책에서 옛 EC2 줄 제거. 그날 계정 잔재(ECS · RDS · 데모 시절 역할 8개 · 보안그룹 22개 · 키페어 · RDS 스냅샷 5개 · secret `ECS_CLUSTER` · `ECS_SERVICE`)도 지웠다 — 남은 IAM 역할은 ③의 셋뿐이다. ⚠️ 해제한 IP는 팀원의 moodiary 프론트(Vercel)가 `/api` rewrite로 아직 부르고 있었다 — 팀원이 내리기로 했고, 사용자가 그 사이 위험을 받아들였다.
같은 서버에 얹혀 있던 facefit(다른 미니앱의 API)은 개발 중단으로 옮기지 않고 걷어냈다 — DNS · ECR · SSM `/facefit` · 배포 역할 · S3 자산을 2026-12-05 지웠고, 마지막 DB 덤프 보관본도 같은 날 사용자 결정으로 지웠다(facefit 데이터는 이제 어디에도 없다).
