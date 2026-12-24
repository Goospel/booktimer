# 트러블슈팅 — 작업 중 만난 함정과 해결법

> 1분+ 디버깅한 함정은 원인이 잡히면 **먼저 가드(테스트·코드 가드·설정·훅)로 막는다**. 막았으면 T 파일 대신 [guards.md](guards.md) 한 줄, 못 막았으면 4필드(**증상 / 원인 / 해결 / 재발방지**) 항목.
> 각 항목은 **파일 1개**(`troubleshooting/T-###.md`)다. `troubleshooting/archive/` = 2026-12 정리로 옮긴 닫힌 항목·1회차 옛 항목, 목차에 없음. 아래 목차는 **자동 생성** — 손대지 않는다.
> 찾을 때는 이 파일을 Read하지 말고 검색한다: `Select-String -Path claude-docs/troubleshooting/T-*.md, claude-docs/troubleshooting/archive*/T-*.md -Pattern '^summary:' | Select-String '<키워드>'` · `Select-String -Path claude-docs/guards*.md -Pattern '<키워드>'`.

## 규칙

- **항목 1건 = 파일 1개**: `troubleshooting/T-###.md`. T번호는 프로젝트 전역 시퀀스(빈 번호 없이 이어붙인다 — `archive/` 번호까지 센다).
- **4필드는 `guard:`·`legacy:`가 없는 항목에만 필수**: `- **증상**:` / `- **원인**:` / `- **해결**:` / `- **재발방지**:`. 검사기가 강제한다(누락 시 커밋 거부). frontmatter `guard:`(가드의 경로 한 구절 — 테스트 파일:줄·훅 파일·설정 키)가 있으면 면제되고 목차에 `→ 가드:`로 닫힘 표시된다. 단일 파일에서 이관한 옛 항목은 `legacy: <날짜 · 출처>`로 4필드 면제 — 새 항목에는 쓰지 않는다.
- **frontmatter `summary:`**: 목차 한 줄의 **단일 출처**. 본문 H1은 `# T-### · 제목`(파일명과 번호 일치).
- **2회차**: 새 번호를 만들지 않는다 — 먼저 이 프로젝트 `summary:`를 검색해 같은 함정이면 그 파일 끝에 `- **2회차** (날짜): …` 한 줄. guards.md 행이 있는 함정이면 가드가 샌 것 — 가드를 고치고 그 행을 갱신한다(강제 수단이 「문서」·「없음·문서」뿐인 행은 archive/ 원문을 `git mv`로 되돌려 회차 줄을 더하고 그 행의 근거를 고친다).
- **승격**: 같은 함정을 2회+ 다른 맥락에서 만나면 프로젝트 로컬 → 글로벌(계단 선택은 `/hookify`의 배치·승격 사다리). 승격 후 본문은 지우지 말고 frontmatter에 `promoted: <대상>`을 달아 이력을 보존한다.
- **목차는 자동 생성**: 손으로 고치지 말고 `scripts/rebuild-troubleshooting-index.ps1`을 돌린다. pre-commit 훅이 stale이면 커밋을 거부한다.

## 이관 이력

2026-09-25 단일 파일(810KB · T-001~T-256, 결번 T-024·T-025·T-026)을 분할했다. 이관 항목은 frontmatter `legacy:`로 표시되어 4필드 검사를 면제받는다(원문 그대로 — 헤딩형 126 · 표 행형 127). 옛 「🔁 재발·승격 트래커」 표는 [troubleshooting-tracker.md](troubleshooting-tracker.md)에 **동결** — 이후 회차는 각 T 파일 끝의 `- **N회차**` 줄, 승격은 `promoted:`/`guard:`. 변환 스크립트: `scripts/migrate-troubleshooting-split.ps1`.

2026-12-20 정리: 닫힌 항목 51개(`guard:` 32 · `promoted:` 19)는 [guards.md](guards.md) 행이 됐고, 그 파일들과 열림·1회차 이하 214개는 `git mv`로 `troubleshooting/archive/`에 옮겼다(이름만 바뀜 — 코드 주석의 `T-###`는 그대로 풀린다). 목차에는 열림이고 2회차 이상이거나 60일 안에 생긴 항목만 남겼다(1회 정리 — 이후 자동으로 옮기지 않는다). 설계: `~/.claude/docs/2026-12-17-slim-guards-design.md` §5.5.

## 항목 목차 (자동 생성 — 직접 편집 금지)

<!-- INDEX:START -->
<!-- ⚙️ 자동 생성 — 직접 편집하지 마세요. scripts/rebuild-troubleshooting-index.ps1 이
     각 항목의 frontmatter(summary)에서 재생성합니다. 내용을 바꾸려면 그 항목의
     summary를 고치세요(단일 출처). 최신 항목이 위. -->

- [T-260](troubleshooting/T-260.md) · 프로젝트 훅(settings.json과 스크립트)은 세션을 시작한 체크아웃(`CLAUDE_PROJECT_DIR`)의 것이 돈다 — 메인 체크아웃에서 시작한 세션이 다른 워크트리에서 고친 훅은 머지하고 메인을 당기기 전까지 실제 훅 러너에 반영되지 않는다(2026-09-30 T-259: 브랜치에서 lib을 고친 뒤에도 실러너에선 한글 경로 커밋이 그대로 생겼고, 같은 입력을 브랜치 훅에 직접 넣으면 차단 · 메인 pull 뒤 실러너도 차단). 그 워크트리에서 시작한 세션(`claude -p` 등)이면 그 워크트리의 훅이 돈다(2026-10-05 정정, T-262). 단 **데스크톱 앱 워크트리 세션은 메인에서 시작한 세션이다** — `CLAUDE_PROJECT_DIR`·훅 cwd가 메인 체크아웃이라, 워크트리 `.claude/settings(.local).json`에 넣은 훅은 돌지 않는다(2026-12-21 2회차) **→ 가드: 없음 — 러너 동작이다. 2026-10-05부터 훅 명령이 `${CLAUDE_PROJECT_DIR}` 절대 경로(T-262)라 어느 체크아웃의 훅이 도는지는 cwd와 무관하게 세션 시작 위치 하나로 정해진다. 브랜치의 훅은 `.claude/hooks/tests/*.sh` 하니스(훅 파일을 stdin으로 직접 실행)로 검증하고, 실러너 확인은 그 워크트리 루트에서 새 세션(`claude -p`)을 열거나 머지 → 메인 체크아웃 `git pull --ff-only` 뒤로. 반대 방향도 같다 — 메인에서 시작한 세션은 브랜치에서 훅을 망가뜨려도 멀쩡해 보인다**
- [T-256](troubleshooting/T-256.md) · 「두 분기의 `<Profile>`은 서로 다른 JSX라 재마운트된다」가 틀렸다 — React는 키 없는 최상위 프래그먼트를 배열로 풀어 맞추므로 두 분기가 같은 fiber로 이어진다
- [T-220](troubleshooting/T-220.md) · 자체 뒤로가기가 토스 네이티브 내비게이션 바의 뒤로가기와 중복 노출 — 비게임 출시 체크리스트의 「필수」 항목이라 판정 편차가 아니다. 그리고 그 「<」는 뒤로가기가 아니라 **종료 버튼**이었다
- [T-203](troubleshooting/T-203.md) · 규칙을 설명하는 주석이 그 규칙의 소스 계측을 깨뜨린다 — 좋은 주석일수록 위험하다
- [T-181](troubleshooting/T-181.md) · `indexOf(A) < indexOf(B)` 순서 단언은 A가 없으면 `-1`이라 저절로 참이다 — 구현 전 RED에서 조용히 통과한다
- [T-167](troubleshooting/T-167.md) · 리버스프록시가 `Forwarded`(RFC 7239)를 안 지우면 클라이언트가 자기 IP를 신고할 수 있다 — `X-Forwarded-For`만 막혀 있다고 안심하면 놓친다
- [T-161](troubleshooting/T-161.md) · 메인 테스트 스위트의 H2 스키마엔 마이그레이션의 유니크·CHECK 제약이 없다 — 그 제약을 겨눈 테스트는 제약을 지워도 안 깨지는 공허한 테스트가 된다
- [T-149](troubleshooting/T-149.md) · 정적 렌더(`renderToStaticMarkup`) 하니스는 effect·이벤트를 안 돌리므로 "호출하지 않는다"류 카운트 단언은 항상 통과 — 구조적으로 공허한 테스트
- [T-123](troubleshooting/T-123.md) · 커스텀 `display`(flex/grid)를 준 요소를 JS `[hidden]`으로 토글해도 author가 UA `[hidden]{display:none}`을 이겨 안 숨겨진다 (T-035 재발 3회차)
- [T-107](troubleshooting/T-107.md) · `git add`와 `git commit`을 한 명령으로 묶으면 PreToolUse 자동수정 훅(목차·번들)이 skip된다 — add는 별도 호출로
- [T-085](troubleshooting/T-085.md) · PowerShell `docker exec … mysql -e`로 한글 INSERT 시 CP949로 `?????` 저장 — 한글은 Spring API(JSON) 경유 삽입
- [T-049](troubleshooting/T-049.md) · head에 작은 스크립트/마크업을 추가했더니 특정 큰 페이지만 500(IllegalStateException) — 응답 버퍼 임계 + CSRF 세션
- [T-033](troubleshooting/T-033.md) · 큰 페이지에서 폼이 하단에만 있으면 CSRF 숨김필드가 응답 커밋 후 세션 생성 → 500
- [T-027](troubleshooting/T-027.md) · 구글 로그인 중 Chrome "위험한 사이트" 차단 — Safe Browsing이 신규 `.click` 도메인 오탐
- [T-015](troubleshooting/T-015.md) · ddl-auto=update가 기존 컬럼 NOT NULL을 못 풀어 prod 500 / 사설 RDS 수동 ALTER도 막힘
- [T-006](troubleshooting/T-006.md) · Spring Boot 4: `@DataJpaTest` import 경로 변경

<!-- INDEX:END -->
