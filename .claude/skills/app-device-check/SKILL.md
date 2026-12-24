---
name: app-device-check
description: Hootnote(책생글) 앱을 폰·아이패드의 개발 앱으로 확인하기 전에 연다 — 「기기 확인」「폰에서 확인」「Metro 로그 판정」「서버 로그 판정」, 계획의 기기 확인 CHECK를 돌리거나 사용자에게 부탁하기 직전. 시험 서버 켜는 순서, 로컬 DB 조회, Metro·서버 로그 통과 기준이 있다. 웹 화면 확인에는 열지 않는다.
---

# app-device-check — 개발 앱 기기 확인 절차

Metro 명령과 하지 말 것(시험 계정 키 · 로컬 데이터 · QR·링크 · 개발 앱 공유)은 루트 `CLAUDE.md` 「🛠️ 빌드 / 실행 메모」에 있다. 여기는 순서와 판정이다.

## Metro보다 먼저 — 시험 서버

① Docker Desktop을 켠다(Claude 밖에서 — `Start-ScheduledTask StartDockerDesktop`).  
② 서버 탭(Metro 탭과 따로)에서 `./gradlew bootRun`. 앱만 바꾼 PR이면 그 PR 워크트리, 서버도 바꾼 짝 PR이면 서버 쪽 워크트리에서 띄운다.  
③ 그 서버 워크트리 루트에서 `bash .claude/scripts/local-log-gate.sh mark`가 exit 0이어야 한다(exit 3 = 8080이 다른 워크트리 서버 → 멈춘다).  

## 로컬 DB와 개발 버전

- 로컬 DB 조회(허락 불필요)는 그 워크트리 루트에서 `docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" "$MYSQL_DATABASE" -N' <<'SQL'` … `SQL`(heredoc이라 SQL 속 `'$.turns'` 따옴표가 깨지지 않는다).
- 기본이 「개발 버전」이다(사용자 지정 2026-12-08): 개발 모드 + 더미 글(`EXPO_PUBLIC_DUMMY_BLOG=1` — 홈에 앱 안 가짜 글을 채워 스크롤 · 탭 바 확인이 되게, 서버에 쓰지 않는다 · `app/src/api/devFixtures.ts`). 더미 글은 개발 모드에서만 켜진다 — 끊김 측정처럼 릴리스 모드(`--no-dev --minify`)가 필요할 때만 그 둘을 붙이고, 그때는 더미 글이 꺼져 실데이터로 본다.

## Metro 로그 판정

**Metro 로그 판정 (2026-12-09~ · 로그 중계 2026-12-21~)**: 기기 확인을 시작할 때 앱을 앱 전환기에서 완전히 닫고 다시 열게 한다(또는 Metro 탭에서 `r` — 백그라운드에서 돌아오는 것만으로는 안 찍힌다. 앱이 실릴 때마다 Metro에
`[fonts] ok 4/4`가 찍힌다 — `app/src/theme/fontCheck.ts`). 개발 빌드의 console 줄은 앱이 Metro에 따로 연 소켓(`app/src/lib/devLogRelay.ts`)으로 가서 백그라운드(홈 · 다른 앱 · PiP)를 다녀와도 오고, 줄 끝(여러 줄이면 그 항목 끝)에 실림 안 번호 `#n`이 붙는다.
끝나면 앱을 한 번 앞으로 가져와 10초 뒤 터미널 읽기 도구로 Metro 탭을 읽는다 — 앞으로 올 때마다 꼬리 표지 `[devlog] active #k`가 한 줄 온다.
판정 구간은 둘이다. **번호 구간** = 마지막 `[fonts] ok 4/4` ~ 그 뒤 마지막 `[devlog] active` — 번호 연속은 여기서 잰다. **세는 구간** = 같은 실림의 `[fonts] ok 4/4` 뒤 보이는 줄 전부(마지막 꼬리 뒤 줄과 10초 기다린 끝까지) — ERROR · WARN 수 · `[api] fail` · 있음 · 없음 판정은 여기서 한다(꼬리는 앞으로 오는 순간 다른 처리보다 먼저 번호를 받아, 그 순간 찍힌 줄은 꼬리 뒤에 온다). 확인을 시작할 때 실린 `[fonts] ok 4/4 #n`이 확인 끝까지 마지막이어야 한다 — 그 뒤 `[fonts] ok`가 또 있으면 「Metro 판정 불가(다시 실림)」로 보고한다(다시 실리면 번호가 1부터 다시 시작해, 그 앞에서 빠진 줄이 구간 밖으로 가려진다). 번호 구간의 번호가 빈 곳 없이 이어져야 한다(같은 번호가 두 번이면 다시 보낸 것 — 하나로 센다 · 번호가 다 있으면 찍힌 순서는 보지 않는다 — 스택이 달린 WARN · ERROR는 Expo가 심볼화를 마친 뒤 찍어 뒤 번호보다 늦게 올 수 있다). 빈 번호가 있거나 꼬리 표지가 안 오면(한 번 더 앞으로 가져와 10초 뒤에도) 「Metro 판정 불가(빈 번호 a~b · 꼬리 없음)」로 보고한다 — 「그 줄이 안 왔다」는 없음 판정은 이 조건을 채운 구간에서만 통과로 적는다.
세는 구간의 ERROR · WARN 머리 줄을 센다 — 예상 줄을 빼고 0이어야 통과, 있으면 원인을 보고에(`[fonts] missing …`이 찍혀도 보고 대상). 예상 줄은 둘: 실릴 때마다 한 번 `WARN  Linking found multiple possible URI schemes …`(expo-linking — `_layout.tsx`의 LogBox 숨김은 Metro엔 안 듣는다) · 실림당 많아야 한 번 — `WARN  Disconnected from Metro…` 또는 `WARN  Cannot connect to Metro.`(둘 중 먼저 난 하나 — RN 자체 HMR 소켓이 닫혔다는 알림. 실패로 닫히면 RN이 error를 close보다 먼저 내서 뒤의 문구가 된다. 백그라운드 · Metro 재시작 · 와이파이 끊김. Fast Refresh만 멈추고 판정 줄은 중계로 온다. 기기 화면 위 빨간 띠 「Fast Refresh disconnected」도 같은 것 — 닫기 단추로 닫는다).
세는 구간의 `[api] fail` 줄(개발 빌드의 서버 요청 실패 — LOG라 위 수에 안 든다 · `app/src/api/failLog.ts`)도 세어 줄마다 기대한 실패(일부러 끊은 연결 · 409 낡은 판 등)인지 적는다 — 기대 밖이면 원인을 보고에(통과로 덮지 않는다). `rid=`가 있으면 서버 워크트리에서 `grep -n '<rid>' build/logs/app.log`.
같은 실림의 `[fonts] ok 4/4` 바로 위에 `[api] base http://<IP>:8080`이 있어야 한다. IP가 Metro QR 주소의 IP와 다르거나 `[api] base none`이면 멈춘다(엉뚱한 서버 · 주소 없음).
`[fonts] ok 4/4` 줄이 안 보이면(다른 탭 · 앱이 안 붙음 · 밀려남 — 읽을 줄 수를 늘려도) 「Metro 판정 불가」로 보고한다. 탭에서 밀려났으면 `app/`에서 `npx expo command:events <Metro를 띄운 워크트리 폴더 이름> --filter metro:client_log --since 30m`으로 다시 읽는다(JSONL — `data` 끝 칸이 번호). 시각은 줄 안의 `@` 값(기기 UTC)으로 비교한다 — 중계가 몰아 보낸 줄은 Metro에 늦게 찍힌다.
서버 쪽은 그 서버 워크트리의 `build/logs/app.log`다.

## 끝날 때

서버 쪽: 확인을 마치면 그 서버 워크트리 루트에서 `bash .claude/scripts/local-log-gate.sh check`(exit 0). 끝나면 8080을 반납한다(기존 규칙).
