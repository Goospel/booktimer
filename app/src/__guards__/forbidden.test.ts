import { readdirSync, readFileSync, statSync } from 'fs';
import { join, resolve } from 'path';

// 금지 표 — 앱 소스에 있으면 안 되는 것(범위 보충 §6.1). 행마다 금지 문자열을 심은 픽스처로 검사가 실제로 잡는지 본다.
// 뒤 PR이 행을 더한다(PR-F REQ-91 · PR-S1 REQ-98 · PR-S2 REQ-101).

const APP_SRC = resolve(__dirname, '..');

interface Row {
  id: string;
  pattern: RegExp;
  /** app/src 기준 상대 경로 접두 — 이 행이 보지 않는 곳 */
  skip: string[];
  planted: string;
  /** 주석을 걷은 소스에서 찾는다(낱말 금지 — 주석의 「왜」는 남겨도 된다) */
  strip?: boolean;
  /** app/src 기준 상대 경로 접두 — 있으면 이 행은 여기만 본다(심은 픽스처도 첫 접두 안에 둔다) */
  only?: string[];
}

const ROWS: Row[] = [
  // 측정 중 밤 화면 폐지 — 밤 토큰은 테마(와 위젯)만 쓴다.
  { id: 'REQ-107', pattern: /\bnight\./, skip: ['theme', 'widgets'], planted: 'backgroundColor: night.desk' },
  // 미니앱 이름 경로를 앱이 부르지 않는다 — 폐기 때 할 일 0(/api/app/* 별칭만).
  { id: 'REQ-109', pattern: /\/api\/(?:miniapp|toss)\//, skip: [], planted: "request('/api/toss/logout')" },
  // 부채는 영원히 뺀다 — 앱은 밀린 시간 필드를 읽지도 그리지도 않고 지우개를 부르지 않는다.
  {
    id: 'REQ-91',
    pattern: /\b(?:remainingSeconds|carriedDebtSeconds|carryover|debtWaiverAvailable)\b|debt-waiver/,
    skip: [],
    planted: 'const left = d.carriedDebtSeconds',
  },
  // 공개 범위 · 공유는 웹이 맡는다 — 앱은 그 문을 부르지 않는다(v1 REQ-40). 웹 /books 주소는 걸리지 않는다.
  { id: 'REQ-40', pattern: /\/(?:visibility|share)\b/, skip: [], planted: "request(`/api/stories/${id}/share`)" },
  // 대시보드는 todayDashboard로만 읽는다 — 서버가 아직 전날로 센 응답(자정을 걸친 늦은 응답 · 시계 앞섬)을 쓰면 「새 날짜 + 전날 값」이다(REQ-348).
  // 함수를 넘기는 todayDashboard(reading.dashboard)는 괄호가 없어 걸리지 않고, 여러 줄 사슬(reading 다음 줄의 .dashboard())은 걸린다.
  { id: 'REQ-348', pattern: /\.dashboard\(\)/, skip: [], planted: 'const d = await reading.dashboard();', strip: true },
  // 날 요청으로 비켜 가는 길도 막는다 — 대시보드 경로는 client.ts의 reading.dashboard 하나만 적는다(짝 client.test는 401 · 끊김을 그 경로로 잰다).
  { id: 'REQ-348 경로', pattern: /['"`]\/api\/dashboard\b/, skip: [join('api', 'client.ts'), join('api', 'client.test.ts')], planted: "const d = await request<Dashboard>('/api/dashboard');", strip: true },
  // 키보드 위 막대는 KeyboardAvoidingView 안 보통 View다 — InputAccessoryView는 다시 마운트한 입력칸에 안 붙었다(U-05a 실측).
  // 낱말이 아니라 JSX 사용을 본다 — 「왜 안 쓰는가」를 적은 주석은 남겨도 된다(PR-H 사양 §8-27).
  { id: 'REQ-136', pattern: /<InputAccessoryView\b/, skip: [], planted: '<InputAccessoryView nativeID="bar">' },
  // 공부엔 목표 · 회당 시간 · 회독이 없다(사용자 결정) — 앱은 그 문을 부르지도 그 필드를 읽지도 않는다.
  {
    id: 'REQ-98',
    pattern: /\/(?:session-goal|read-count)\b|\b(?:sessionGoalSeconds|readCount)\b/,
    skip: [],
    planted: 'request(`/api/study/books/${id}/session-goal`)',
  },
  // 돈을 받고 여는 기능은 없다(v1 REQ-40 둘째 이름 · R-10 — 2026-12-15 개정: 1.4.0 응원 · 1.4.1 모임 참가권은 「응원」 · 「구매」 · 「참가권」으로 쓴다) — 화면 · 문자열에 결제 · 구독 · 프리미엄 · 유료 낱말이 없다. 주석의 「구독」(이벤트 구독)은 걸리지 않는다.
  { id: 'REQ-40 결제', pattern: /결제|구독|프리미엄|유료/, skip: [], planted: '<Txt v="B2">프리미엄으로 질문 더 받기</Txt>', strip: true },
  // RNHostView matchContents 양 축이면 너비를 RN 글에서 받아 줄바꿈 없이 시트 밖으로 잘린다 — false 아니면 { vertical: true }만(T-274).
  // 앵커는 <RNHostView 여는 태그 안([^<]) — Host matchContents(SwiftUI 내용 맞춤)는 다른 방향이라 걸지 않는다.
  {
    id: 'T-274 시트 너비',
    pattern: /<RNHostView\b[^<]*?\bmatchContents\b(?!\s*=\s*\{\s*(?:false|\{\s*vertical\s*:\s*true\s*,?\s*\})\s*\})/,
    skip: [],
    planted: '<RNHostView matchContents>',
    strip: true,
  },
  // 달성 순간 알림 글은 lib(goalMetNotice · goalBody)만 만든다 — 화면이 조건을 스스로 달면 목표 0의 헛 알림이 돌아온다(REQ-178).
  // goalBody도 lib 밖에선 금지 — 화면이 글을 빌려 와 조건을 스스로 달아도 같은 헛 알림이다(리뷰 M11b).
  { id: 'REQ-178', pattern: /오늘 목표를 채웠어요|\bgoalBody\b/, skip: ['lib'], planted: "setNotice({ message: `오늘 목표를 채웠어요 · ${progress.streak}일째` })", strip: true },
  // 목표 줄 단서는 「바꾸기」 하나다 — 「목표 없음」을 고른 사람에게 목표를 권하지 않는다(REQ-177). 미니앱(동결)의 「정하기」는 앱 소스 밖이다.
  { id: 'REQ-177', pattern: /정하기/, skip: [], planted: "const goalCue = dash.todayGoalSeconds > 0 ? '바꾸기' : '정하기';", strip: true },
  // 글은 여백 쪽지로 합쳤다(D9) — 앱은 /api/app/drafts를 부르지 않는다. 옛 기기 칸을 옮기는 draftMigrate만 예외(J5 — 옛 JS가 사라지면 함께 지운다).
  // 짝 테스트(draftMigrate.test)는 기본 deps가 그 경로를 부르는지 단언하려고 경로를 적는다 — 앱 호출이 아니다(재리뷰 C).
  { id: 'REQ-224', pattern: /\/api\/app\/drafts\b/, skip: [join('lib', 'draftMigrate.ts'), join('lib', 'draftMigrate.test.ts')], planted: "request<DraftView>(`/api/app/drafts/${id}`)", strip: true },
  // 여백은 나만 본다(D1) — 「공개 책이에요」 확인 시트는 걷혔다.
  { id: 'REQ-223', pattern: /공개 책이에요/, skip: [], planted: '<Txt v="H2">공개 책이에요</Txt>', strip: true },
  // 「글」은 이제 블로그 글이다(D1 · D2 · D9) — 쪽지 화면 · 채팅 부품 · 그 문구를 내는 lib에 「이 글」 · 「내 글」 · 「쓴 글」이 없다(F1 §4.5 — 「쪽지」 · 「생각」).
  // 여백 채팅 PR-3 — 띠 · 질문 시트가 없어지고 채팅 부품 셋 · lib/chat이 그 문구를 낸다(설계 2026-12-13 §6 ②)
  {
    id: 'REQ-221 낱말',
    pattern: /이 글|내 글|쓴 글/,
    skip: [],
    only: [
      join('app', 'margin'),
      join('components', 'ChatTurns.tsx'),
      join('components', 'OwlTurn.tsx'),
      join('components', 'Composer.tsx'),
      join('lib', 'chat.ts'),
      join('lib', 'questions.ts'),
      join('lib', 'aiStep.ts'),
      join('lib', 'draftSync.ts'),
      join('lib', 'dictation.ts'),
    ],
    planted: "const LAST_ROUND = '이 글에서 받을 수 있는 질문을 모두 받았어요';",
    strip: true,
  },
  // 앱 측정의 시작은 서버에 보내지 않는다(타이머 오프라인 Q1) — 기기 원장에 적고, 끝나면 마감 문으로만 올린다. 서버 시작은 비멱등이라 지하에서 유령 측정을 남긴다.
  { id: 'REQ-377', pattern: /\/api\/(?:sessions|study)\/start\b/, skip: [], planted: "request('/api/sessions/start', { body: { bookId } })", strip: true },
  // 응원은 자선이 아니다(3.2.2(iv) 오해 방지 · 설계 2026-12-16 REQ-09) — 화면 · 문자열에 기부 · 후원 낱말이 없다.
  { id: '응원 REQ-09 기부 · 후원', pattern: /기부|후원/, skip: [], planted: '<Txt v="B2">개발자 후원하기</Txt>', strip: true },
];

// 블록 주석 · 줄 주석을 걷는다. URL의 //(앞이 :)는 주석이 아니다.
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const SELF = join('__guards__');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(name) ? [p] : [];
  });
}

const ALL = files(APP_SRC).map((p) => ({ rel: p.slice(APP_SRC.length + 1), text: readFileSync(p, 'utf8') }));

function hits(row: Row, all = ALL): string[] {
  return all.filter((f) => !f.rel.startsWith(SELF) && !row.skip.some((s) => f.rel.startsWith(s)))
    .filter((f) => !row.only || row.only.some((s) => f.rel.startsWith(s)))
    .filter((f) => row.pattern.test(row.strip ? stripComments(f.text) : f.text))
    .map((f) => f.rel);
}

const plantedRel = (row: Row) => (row.only ? join(row.only[0], 'planted.tsx') : join('app', 'planted.tsx'));

test('금지 표 · 검사할 소스 파일을 실제로 읽는다(빈 집합이면 늘 초록)', () => {
  expect(ALL.filter((f) => !f.rel.startsWith(SELF)).length).toBeGreaterThanOrEqual(3);
});

// 같은 스캐너에 심은 파일을 넣는다 — 스캐너가 망가져 늘 0을 내면 여기서 깨진다(범위 보충 §6.1).
test.each(ROWS)('$id · 심은 픽스처는 같은 스캐너에서 잡힌다(양성 대조)', (row) => {
  expect(hits(row, [{ rel: plantedRel(row), text: row.planted }])).toHaveLength(1);
});

test('REQ-107 · 화면 코드에 밤 토큰 사용이 없다(위젯·테마 제외 — 심은 픽스처는 잡힌다)', () => {
  expect(hits(ROWS[0])).toEqual([]);
});

test('REQ-109 · 앱 소스에 /api/miniapp/·/api/toss/ 호출이 없다(심은 픽스처는 잡힌다)', () => {
  expect(hits(ROWS[1])).toEqual([]);
});

test('REQ-377 · 앱 소스에 서버 시작 문 호출이 없다(심은 픽스처는 잡힌다)', () => {
  const row = ROWS.find((r) => r.id === 'REQ-377')!;
  expect(hits(row)).toEqual([]);
  // 양성 대조 — 공부 문 · 템플릿 문자열도 잡힌다. 음성 대조 — 주석의 낱말 · 마감 문 · 정지 문은 걸리지 않는다
  expect(hits(row, [{ rel: join('lib', 'planted.ts'), text: "request<unknown>(`/api/study/start`, { body: { bookId } })" }])).toHaveLength(1);
  expect(hits(row, [{ rel: join('lib', 'planted.ts'), text: "// 옛 /api/sessions/start는 부르지 않는다\nrequest('/api/sessions/finish'); request('/api/study/stop');" }])).toEqual([]);
});

test('REQ-91 · 앱 소스에 부채 필드 읽기와 지우개 호출이 없다(심은 픽스처는 잡힌다)', () => {
  expect(hits(ROWS[2])).toEqual([]);
  expect(hits(ROWS[2], [{ rel: join('app', 'planted.tsx'), text: "request('/api/miniapp/debt-waiver')" }])).toHaveLength(1);
});

test('REQ-136 · 앱 소스에 InputAccessoryView가 없다(심은 픽스처는 잡힌다)', () => {
  const row = ROWS.find((r) => r.id === 'REQ-136');
  expect(row).toBeDefined();
  expect(hits(row!)).toEqual([]); // 여백 쓰기의 「InputAccessoryView가 아니라」 주석은 JSX 사용이 아니라 걸리지 않는다
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: 'const why = "InputAccessoryView가 아니라 보통 View"' }])).toEqual([]);
});

test('REQ-40 · 앱 소스에 /visibility·/share 호출이 없다(심은 픽스처는 잡힌다)', () => {
  expect(hits(ROWS[3])).toEqual([]);
  expect(hits(ROWS[3], [{ rel: join('app', 'planted.tsx'), text: "request(`/api/books/${id}/visibility`, { body })" }])).toHaveLength(1);
  // 웹 공개 설정 화면(/books)을 여는 주소는 공개 문 호출이 아니다
  expect(hits(ROWS[3], [{ rel: join('app', 'planted.tsx'), text: "Linking.openURL('https://booktimer.app/books')" }])).toEqual([]);
});

test('REQ-348 · 대시보드는 todayDashboard로만 읽는다 — 앱 소스에 .dashboard() 직접 호출이 없다(여러 줄 사슬은 잡히고 함수 넘기기는 안 잡힌다)', () => {
  const row = ROWS.find((r) => r.id === 'REQ-348');
  expect(row).toBeDefined();
  expect(hits(row!)).toEqual([]);
  const at = (text: string) => hits(row!, [{ rel: join('app', 'planted.tsx'), text }]);
  expect(at('void reading\n  .dashboard()\n  .catch(() => null)')).toHaveLength(1); // 여러 줄 사슬
  expect(at('const d = await todayDashboard(reading.dashboard);')).toEqual([]); // 함수 넘기기
  expect(at('// 옛 코드는 reading.dashboard()를 바로 불렀다')).toEqual([]); // 주석의 「왜」는 남겨도 된다
  const path = ROWS.find((r) => r.id === 'REQ-348 경로')!;
  expect(hits(path)).toEqual([]); // client.ts 한 곳만 경로를 적는다
  expect(hits(path, [{ rel: join('app', 'planted.tsx'), text: 'request<Dashboard>(`/api/dashboard`)' }])).toHaveLength(1);
  expect(hits(path, [{ rel: join('api', 'client.ts'), text: "dashboard: () => request<Dashboard>('/api/dashboard')," }])).toEqual([]);
});

test('REQ-98 · 앱 소스에 회당 시간·회독 호출이 없다(심은 픽스처는 잡힌다)', () => {
  const row = ROWS.find((r) => r.id === 'REQ-98');
  expect(row).toBeDefined();
  expect(hits(row!)).toEqual([]);
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: 'request(`/api/study/books/${id}/session-goal`)' }])).toHaveLength(1);
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: 'const n = b.readCount' }])).toHaveLength(1);
});

test('REQ-40 · 앱 소스에 결제·구독·프리미엄 문구가 없다', () => {
  const row = ROWS.find((r) => r.id === 'REQ-40 결제');
  expect(row).toBeDefined();
  expect(hits(row!)).toEqual([]);
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: row!.planted }])).toHaveLength(1);
  // 주석 대조 — 주석의 「구독」(이벤트 구독)은 걸리지 않고, URL의 //는 주석이 아니라 걷지 않는다
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: '// 화면을 떠날 때도 구독을 지운다' }])).toEqual([]);
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: "Linking.openURL('https://booktimer.app/terms') // 결제 없음" }])).toEqual([]);
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: "Linking.openURL('https://booktimer.app/결제') // 주석" }])).toHaveLength(1);
  // 갈래마다 양성 대조 — 「구독」 · 「유료」를 패턴에서 빼면 여기서 걸린다
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: '<Txt v="B2">구독하고 질문 더 받기</Txt>' }])).toHaveLength(1);
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: '<Txt v="B2">유료 질문</Txt>' }])).toHaveLength(1);
});

test('T-274 · RNHostView matchContents는 양 축을 쓰지 않는다(글이 들어가면 { vertical: true })', () => {
  const row = ROWS.find((r) => r.id === 'T-274 시트 너비');
  expect(row).toBeDefined();
  expect(hits(row!)).toEqual([]);
  const at = (text: string) => hits(row!, [{ rel: join('app', 'planted.tsx'), text }]);
  // 양 축(맨 이름 · true · 두 축 객체 · 줄바꿈된 JSX)은 잡힌다
  expect(at('<RNHostView matchContents>')).toHaveLength(1);
  expect(at('<RNHostView matchContents={true}>')).toHaveLength(1);
  expect(at('<RNHostView matchContents={{ vertical: true, horizontal: true }}>')).toHaveLength(1);
  expect(at('<RNHostView\n  matchContents\n>')).toHaveLength(1);
  expect(at('<RNHostView style={s} onLayout={() => go()} matchContents>')).toHaveLength(1);
  // Host matchContents(SwiftUI 내용으로 RN 상자를 맞추는 정상 꼴 — @expo/ui MenuView)는 이 행의 대상이 아니다
  expect(at('<Host matchContents style={style}>')).toEqual([]);
  expect(at('<RNHostView matchContents={false}>\n  <Host matchContents>')).toEqual([]);
  // 끔 · 세로만 · 주석은 걸리지 않는다
  expect(at('<RNHostView matchContents={false}>')).toEqual([]);
  expect(at('<RNHostView matchContents={{ vertical: true }}>')).toEqual([]);
  expect(at('// matchContents 양 축 금지')).toEqual([]);
});

test('REQ-178 · 달성 순간 알림 글은 lib만 만든다 — 화면이 스스로 조건을 달지 않는다(심은 픽스처는 잡힌다)', () => {
  const row = ROWS.find((r) => r.id === 'REQ-178');
  expect(row).toBeDefined();
  expect(hits(row!)).toEqual([]);
  // goalBody 갈래 양성 대조 — 화면이 lib 글을 빌려 와 조건을 스스로 다는 꼴(M11b)도 잡힌다
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: 'if (was === false && p.filled) setNotice({ message: goalBody(p.streak) })' }])).toHaveLength(1);
  // lib 안 · 주석은 걸리지 않는다
  expect(hits(row!, [{ rel: join('lib', 'reminders.ts'), text: 'goalBody(progress.streak)' }])).toEqual([]);
  expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: '// goalBody는 lib만 부른다' }])).toEqual([]);
});

// A1 화면 몫이 draft 화면 · 홈 reading.drafts() · client.ts의 drafts 함수를 지웠다 — 옛 글 화면으로 가는 길도 0.
test('REQ-224 · 앱이 /api/app/drafts를 부르지 않는다 — draftMigrate만 예외(심은 픽스처는 잡힌다)', () => {
  const row = ROWS.find((r) => r.id === 'REQ-224');
  expect(row).toBeDefined();
  expect(hits(row!)).toEqual([]);
  // 옛 글 화면 라우트 파일 · 그리로 가는 주소 0(심은 주소는 같은 식에 잡힌다)
  const toDraft = /['"`]\/draft\//;
  expect(ALL.filter((f) => !f.rel.startsWith(SELF) && (f.rel.startsWith(join('app', 'draft')) || toDraft.test(stripComments(f.text)))).map((f) => f.rel)).toEqual([]);
  expect(toDraft.test('router.push(`/draft/${d.id}`)')).toBe(true);
  const at = (rel: string, text: string) => hits(row!, [{ rel, text }]);
  expect(at(join('app', 'planted.tsx'), "request('/api/app/drafts')")).toHaveLength(1); // 목록 꼴도 잡힌다
  expect(at(join('lib', 'draftMigrate.ts'), row!.planted)).toEqual([]); // 예외 파일
  expect(at(join('lib', 'draftMigrateX.ts'), row!.planted)).toHaveLength(1); // 예외는 그 파일 하나뿐
  expect(at(join('app', 'planted.tsx'), '// 옛 /api/app/drafts는 410이다')).toEqual([]); // 주석의 「왜」는 남겨도 된다
});

test('REQ-223 · 앱 소스에 「공개 책이에요」 확인이 없다 — 여백은 나만 봐요(심은 픽스처는 잡힌다)', () => {
  const row = ROWS.find((r) => r.id === 'REQ-223');
  expect(row).toBeDefined();
  expect(hits(row!)).toEqual([]);
});

test('REQ-221 · 쪽지 화면 문구에 「이 글」 · 「내 글」 0 — 쪽지 화면 · 채팅 부품 · chat · questions · aiStep · draftSync만(심은 픽스처는 잡힌다)', () => {
  const row = ROWS.find((r) => r.id === 'REQ-221 낱말');
  expect(row).toBeDefined();
  expect(hits(row!)).toEqual([]);
  // 범위 안 파일이 실제로 읽힌다 — 이름이 바뀌어 판정 범위에서 조용히 빠지지 않게
  for (const p of row!.only!) expect([p, ALL.some((f) => f.rel.startsWith(p))]).toEqual([p, true]);
  const at = (rel: string, text: string) => hits(row!, [{ rel, text }]);
  expect(at(join('components', 'OwlTurn.tsx'), '<Txt v="H2">{`이 글에서 받은 질문 ${rounds}/${ROUNDS_MAX}`}</Txt>')).toHaveLength(1);
  expect(at(join('lib', 'chat.ts'), "return '쓴 글에 이어 붙어요';")).toHaveLength(1);
  expect(at(join('lib', 'questions.ts'), "return '내 글에서 받은 꼬리 질문';")).toHaveLength(1);
  expect(at(join('lib', 'aiStep.ts'), "const NET = '인터넷에 연결되지 않았어요 — 쓴 글은 이 기기에 남아 있어요';")).toHaveLength(1); // 「쓴 글」 갈래 양성 대조(A1 리뷰 5)
  expect(at(join('lib', 'consentCopy.ts'), "'지금 쓰는 글과 이 글에서 앞서 받은 질문'")).toEqual([]); // 동의 1판은 범위 밖(E2 전 그대로 — J35)
  expect(at(join('lib', 'questions.ts'), '// 꼬리 질문은 내 글을 읽는다')).toEqual([]); // 주석은 걸리지 않는다
  expect(at(join('lib', 'dictation.ts'), "message: '이 글에 넣었어요'")).toHaveLength(1); // 말로 쓰기 문구(FAILURE_NOTICE)도 범위 안
});

// 책 화면 검정 단추는 「여백에 글쓰기」 하나다(D9 · 사용자 확인 질문 1) — 옛 [이 책으로 글쓰기] · 「이 책의 글」 단은 없다.
// 그 아래 외곽선 [읽기 시작]이 둘째 단추다(REQ-275 · F1 확인 질문 2 — 2026-10-31 사용자 확정).
const bookButtons = (src: string) => {
  const s = stripComments(src);
  return {
    buttons: s.match(/<Button\b/g)?.length ?? 0,
    ink: s.match(/<Button kind="ink"/g)?.length ?? 0,
    presses: s.match(/\bonPress=/g)?.length ?? 0, // Pressable · Row로 만든 둘째 동작도 센다(A1 리뷰 17)
    write: /label="여백에 글쓰기"/.test(s),
    start: /<Button kind="outline" label="읽기 시작"/.test(s),
    old: /이 책으로\s*\S*쓰기|이 책의 글/.test(s),
  };
};
test('REQ-220 · REQ-275 · 책 화면 단추 둘 — 검정 「여백에 글쓰기」 하나 + 외곽선 「읽기 시작」 · 「이 책의 글」 없음(옛 화면 꼴 · 둘째 검정을 심으면 잡힌다)', () => {
  const src = ALL.find((f) => f.rel === join('app', 'book', '[id].tsx'));
  expect(src).toBeDefined();
  expect(bookButtons(src!.text)).toEqual({ buttons: 2, ink: 1, presses: 4, write: true, start: true, old: false });
  expect(bookButtons('<Button kind="ink" label="여백 남기기" />\n<Button kind="outline" label="이 책으로 글쓰기" />')).toMatchObject({ buttons: 2, write: false, old: true });
  // A1 리뷰 17 — 누르는 것은 onPress= 수로 센다(상태 세 칸 map 1 · 단추 1 · 쪽지 줄 1 = 3). Button이 아닌 둘째 동작도 잡는다
  const real = src!.text;
  const at = '<Button kind="ink" label="여백에 글쓰기"';
  expect(real.includes(at)).toBe(true);
  const plant = (jsx: string) => bookButtons(real.replace(at, `${jsx}\n      ${at}`));
  expect(plant('<Pressable onPress={() => go()}><Txt>이 책으로 쓰기</Txt></Pressable>')).toMatchObject({ presses: 5, old: true }); // G220d
  expect(plant('<Row title="이 책으로 쓰기" onPress={() => go()} />')).toMatchObject({ presses: 5, old: true }); // 하우스 Row 변형
  expect(plant('<Button kind="outline" label="쓰기" onPress={() => go()} />')).toMatchObject({ buttons: 3, presses: 5 }); // G220a 꼴
  expect(plant('<Button kind="ink" label="이어 쓰기" onPress={() => go()} />')).toMatchObject({ buttons: 3, ink: 2 }); // 검정 둘째
});

// 「블로그」 글자는 lib/names.ts에만(D2 · REQ-295 — A2가 화면에 처음 싣는다). 주석과 테스트 파일(이름 · 기대 글자)은 보지 않는다
const spaceLiterals = (all = ALL) =>
  all.filter((f) => !f.rel.startsWith(SELF) && f.rel !== join('lib', 'names.ts') && !/\.test\.tsx?$/.test(f.rel)).filter((f) => /블로그/.test(stripComments(f.text))).map((f) => f.rel);
test('REQ-295 · 「블로그」 글자는 names.ts에만 — 화면은 SPACE로 조립한다(심은 픽스처는 잡힌다)', () => {
  expect(spaceLiterals()).toEqual([]);
  expect(ALL.some((f) => f.rel === join('lib', 'names.ts') && f.text.includes("SPACE = '블로그'"))).toBe(true); // 이름 한 곳이 실제로 있다
  const at = (rel: string, text: string) => spaceLiterals([{ rel, text }]);
  expect(at(join('app', 'planted.tsx'), '<Txt v="H3">블로그</Txt>')).toHaveLength(1); // 양성 대조
  expect(at(join('app', 'planted.tsx'), '// 블로그 칸\n{/* 블로그 */}')).toEqual([]); // 주석
  expect(at(join('lib', 'planted.test.ts'), "test('REQ-273 · 블로그 3편', () => {})")).toEqual([]); // 테스트 파일
});

test('REQ-177 · 목표 줄 단서는 「바꾸기」 하나다 — 앱 소스에 「정하기」가 없다(심은 픽스처는 잡힌다)', () => {
  const row = ROWS.find((r) => r.id === 'REQ-177');
  expect(row).toBeDefined();
  expect(hits(row!)).toEqual([]);
});

// ── 로그인 경로 가드(PR-P ③) — ROWS 밖: 「금지 문자열」 꼴이 아니라 허용 목록이다 ───────────────
// REQ-174 — 로그인 경로 파일의 console 인자는 문자열 리터럴과 취소 code만. 경로는 join으로 — 윈도에서 rel이 `\`다(SELF와 같은 이유).
// 토큰을 변수로 쥐는 새 파일은 여기에 더한다.
const TOKEN_PATHS = [join('lib', 'auth'), join('api', 'client.ts'), join('lib', 'loginGate.ts'), join('lib', 'deleteVia.ts'), join('lib', 'logout.ts'), join('lib', 'loginResume.ts'),
  join('lib', 'notify.ts'), join('app', '_layout.tsx'), join('app', '(auth)', 'login.tsx'), join('app', 'account-delete.tsx')];
const SAFE_ARG = /^\s*(?:'[^']*'|"[^"]*"|code|r\.type)\s*$/;
function consoleLeaks(all = ALL): string[] {
  const out: string[] = [];
  for (const f of all.filter((x) => TOKEN_PATHS.some((p) => x.rel.startsWith(p))))
    // [^)]는 줄바꿈도 넘는다 — 여러 줄 호출도 본다. 인자 안에 괄호 · 쉼표 든 리터럴이 있으면 허용 꼴이 깨져 걸린다(닫힌 쪽으로 실패)
    for (const m of stripComments(f.text).matchAll(/console\.\w+\(([^)]*)\)/g))
      if (!m[1].split(',').every((a) => SAFE_ARG.test(a))) out.push(`${f.rel}: ${m[0]}`);
  return out;
}

// R-03 — 로그인 SDK 꼴 import 집합이 정확히 넷(허용 목록). 상대 경로는 보지 않는다.
const LOGIN_SDK = /auth|log-?in|sign-?in|oauth|kakao|naver|facebook|firebase|google/i;
const IMPORT = /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm;
function loginSdkImports(all = ALL): string[] {
  const found = new Set<string>();
  for (const f of all.filter((x) => !x.rel.startsWith(SELF)))
    for (const m of f.text.matchAll(IMPORT)) if (!m[1].startsWith('.') && LOGIN_SDK.test(m[1])) found.add(m[1]);
  return [...found].sort();
}

test('REQ-174 · 로그인 경로 파일의 console 호출은 고정 문자열과 취소 code만 싣는다(토큰 이름 · 객체째 · 여러 줄 · 서버 토큰을 심으면 잡힌다)', () => {
  expect(consoleLeaks()).toEqual([]);
  // 목록의 경로가 모두 있다 — 이름이 바뀌어 판정 범위에서 조용히 빠지지 않게
  for (const p of TOKEN_PATHS) expect([p, ALL.some((f) => f.rel.startsWith(p))]).toEqual([p, true]);
  const at = (text: string) => consoleLeaks([{ rel: join('lib', 'auth', 'planted.ts'), text }]);
  // 양성 대조 다섯 — 토큰 이름 · 맨 변수 · 여러 줄 · Bearer 템플릿 · 중첩 호출
  for (const planted of ["console.log('PROBE', cred.identityToken)", 'console.log(t)', 'console.log(\n  res,\n)', 'console.warn(`Bearer ${saved}`)', 'console.log(JSON.stringify(token))']) {
    expect([planted, at(planted)]).toEqual([planted, [expect.any(String)]]);
  }
  // 음성 대조 넷 — 허용 꼴과 주석
  for (const safe of ["console.log('login closed', 'kakao', code)", "console.log('login closed', 'google', r.type)", "console.warn('kakao unlink failed', code)", '// console.log(t)']) {
    expect([safe, at(safe)]).toEqual([safe, []]);
  }
  // 목록 밖 파일은 판정 범위가 아니다(요구 칸에 적은 범위)
  expect(consoleLeaks([{ rel: join('lib', 'format.ts'), text: 'console.log(t)' }])).toEqual([]);
});

test('R-03 · 로그인 SDK import는 Apple · expo-auth-session · 카카오 둘뿐이다(심은 구글 SDK import는 잡힌다)', () => {
  expect(loginSdkImports()).toEqual(['@react-native-kakao/core', '@react-native-kakao/user', 'expo-apple-authentication', 'expo-auth-session']);
  const planted = [
    { rel: join('lib', 'auth', 'planted.ts'), text: "import { GoogleSignin } from '@react-native-google-signin/google-signin';" },
    { rel: join('lib', 'auth', 'planted2.ts'), text: "import * as Google from 'expo-auth-session/providers/google';" },
    { rel: join('lib', 'auth', 'planted3.ts'), text: "import { x } from './google';" }, // 상대 경로는 보지 않는다
    { rel: join('lib', 'auth', 'planted4.ts'), text: "import OneTap from 'react-native-google-one-tap';" }, // 「google」 갈래만 잡는 이름
  ];
  expect(loginSdkImports(planted)).toEqual(['@react-native-google-signin/google-signin', 'expo-auth-session/providers/google', 'react-native-google-one-tap']);
});

// ── 화면 배선 — lib 판정을 화면이 실제로 쓰는가(A1 리뷰). 렌더러는 jest-expo가 끌어오는 선언 안 된 전이 의존이라 기대지 않고 소스로 본다 ─────────
const srcOf = (rel: string) => {
  const f = ALL.find((x) => x.rel === rel);
  if (!f) throw new Error(`없는 파일: ${rel}`);
  return stripComments(f.text);
};
const count = (s: string, needle: string) => s.split(needle).length - 1;
/** 함수 본문(여는 { 부터 짝 맞는 }까지) — 없으면 ''. */
const bodyOf = (s: string, head: string) => {
  const at = s.indexOf(head);
  if (at < 0) return '';
  const open = s.indexOf('{', s.indexOf(')', at));
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return s.slice(open, i + 1);
  }
  return '';
};
const NOTE = join('app', 'margin', '[bookId].tsx');
const BOOK = join('app', 'book', '[id].tsx');
const LIBRARY = join('app', '(tabs)', 'library.tsx');

/** 기존 쪽지 갈래에서 sync.current 대입이 GET · open · applyDoc 뒤에 있다(A1 리뷰 1 — 불러오기 전 정리는 일찍 빠진다). 여백 채팅 PR-3에서 applyText → applyDoc */
const syncAfterLoad = (s: string) => {
  const branch = bodyOf(s, 'if (route.noteId !== null)');
  const assign = branch.indexOf('sync.current = s');
  return assign > branch.indexOf('margins.get(id)') && branch.indexOf('applyDoc(') > 0 && assign > branch.indexOf('applyDoc(') && assign > 0;
};
test('A1 리뷰 1 · 12 · 쪽지 화면 정리는 leaveAction대로 · 떠날 때 저장을 pendingLeave에 · 기존 쪽지는 불러온 뒤에 sync를 잡는다(옛 꼴을 심으면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const cleanup = bodyOf(s.slice(s.indexOf("AppState.addEventListener('change'")), 'return () =>'); // 떠날 때 정리(AppState effect)
  // 판정(leaveAction) → 효과(runLeave) → pendingLeave가 한 식이다(재리뷰 A — 갈래별 효과는 marginSave.test의 runLeave가 본다)
  const LEAVE = /pendingLeave\.set\(\s*runLeave\(\s*leaveAction\(/;
  expect(LEAVE.test(cleanup)).toBe(true);
  expect(LEAVE.test('const act = leaveAction(p);\n if (act === "flush") void s.flush(id);\n pendingLeave.set(Promise.resolve());')).toBe(false);
  // 3차 3 — runLeave에 넘기는 효과 묶음(이른 noteId 읽기 · no-op del · flush→drop을 심으면 잡힌다)
  // 2차 리뷰 반영 — 떠날 때 지우기 전 칸 읽기(local) · 이 기기가 아는 서버 판(seen — 409 뒤 못 읽었으면 null)도 넘긴다(REQ-400 · 401)
  const DEPS = '{ dropNewSlot, createFirst, del: margins.delete, drop: s.drop, flush: (n) => s.flush(n), noteId: () => noteId.current, local: s.local, seen: unreadTheirs.current ? null : (serverRef.current?.revision ?? null) }';
  expect(count(cleanup, DEPS)).toBe(1);
  // 3차 5 — 판정에 「만드는 중」을 넘긴다(adopt 창에 떠나도 새 쪽지 갈래). 빼면 잡힌다
  expect(count(cleanup, 'creating: creating.current !== null')).toBe(1);
  expect(count(cleanup.replace('creating: creating.current !== null', 'creating: false'), 'creating: creating.current !== null')).toBe(0);
  for (const [from, to] of [
    ['noteId: () => noteId.current', 'noteId: () => route.noteId'],
    ['del: margins.delete', 'del: async () => undefined'],
    ['flush: (n) => s.flush(n)', 'flush: s.drop'],
    ['drop: s.drop', 'drop: async () => undefined'],
    ['local: s.local', 'local: async () => null'], // 칸을 읽지 않으면 늘 지운다(REQ-400 길이 다시 열린다)
    ['seen: unreadTheirs.current ? null : (serverRef.current?.revision ?? null)', 'seen: serverRef.current?.revision ?? null'], // 409 뒤 못 읽음을 모른다(REQ-401)
  ]) {
    const mutated = cleanup.replace(from, to);
    expect([from, mutated !== cleanup, count(mutated, DEPS)]).toEqual([from, true, 0]);
  }
  expect(syncAfterLoad(s)).toBe(true);
  // 양성 대조 — 리뷰 때 꼴(GET 전에 대입)은 잡힌다
  const old = 'const load = async () => { sync.current = s;\n if (route.noteId !== null) { const v = await margins.get(id); applyText({ quote: slot.title, text: slot.body }); } }';
  expect(syncAfterLoad(old)).toBe(false);
});

test('A1 리뷰 12 · 책 화면 · 서재는 목록을 읽기 전에 떠날 때 저장을 기다린다(빼면 잡힌다)', () => {
  const waitsBefore = (s: string, list: string) => /pendingLeave\.wait\(\)\.then\(\(\) => margins\.(?:ofBook|bookless)\(/.test(s) && s.includes(list);
  expect(waitsBefore(srcOf(BOOK), 'margins.ofBook(id)')).toBe(true);
  expect(waitsBefore(srcOf(LIBRARY), 'margins.bookless()')).toBe(true);
  expect(waitsBefore('Promise.all([library.materials(id), margins.ofBook(id)])', 'margins.ofBook(id)')).toBe(false);
});

/** createFirst가 adopt를 기다리기 전에 localId를 비우고 noteId를 세운다(A1 리뷰 6 — 그사이 편집이 새 쪽지 칸을 되살려 고아로 남기지 않게). */
const adoptAfterSwitch = (s: string) => {
  const body = bodyOf(s, 'function createFirst(');
  const adopt = body.indexOf('await adoptNewNote(');
  return adopt > 0 && body.indexOf('localId.current = null') > 0 && body.indexOf('localId.current = null') < adopt && body.indexOf('noteId.current = v.id') > 0 && body.indexOf('noteId.current = v.id') < adopt;
};
test('A1 리뷰 6 · createFirst는 adopt 전에 localId를 비우고 noteId를 세운다(옛 순서를 심으면 잡힌다)', () => {
  expect(adoptAfterSwitch(srcOf(NOTE))).toBe(true);
  const old = 'function createFirst() { await newSlotChain.current;\n if (localId.current !== null) await adoptNewNote(AsyncStorage, u, localId.current, v.id);\n localId.current = null;\n noteId.current = v.id; }';
  expect(adoptAfterSwitch(old)).toBe(false);
});

// J5 · J100 — 앱 시작 동기화는 로그인 게이트 안에서 startSlotSync 한 호출이다(호출을 빼거나 게이트를 늘 return으로 만들면 잡힌다 — A1 리뷰 14).
// 타이머 오프라인 T0(REQ-362 · 363) — 같은 게이트 안에서 그 앞에 측정 가게를 열고 표면 맞추기를 켠다(가게를 안 열면 홈이 「불러오는 중」에 멈춘다).
// 타이머 오프라인 T2(REQ-359) — 같은 게이트 안에서 앱이 꺼져 남은 끝난 측정을 보낸다(기다리지 않는다 — 앞 줄 둘이 화면을 막지 않게).
const START = /useEffect\(\(\) => \{\s*if \(!signedIn\) return;\s*void session\.userId\(\)\.then\(\s*async \(userId\) => \{\s*if \(userId === null\) return;\s*await measureStore\.open\(AsyncStorage, userId\);\s*startSurfaceSync\(\);\s*void flushMeasures\(\)\.catch\(\(\) => undefined\);\s*return startSlotSync\(AsyncStorage, userId\);\s*\},\s*\(\) => undefined,?\s*\);\s*\}, \[signedIn\]\);/;
test('A1 리뷰 14 · _layout이 signedIn 게이트 안에서 startSlotSync를 부른다(빼면 잡힌다)', () => {
  const s = srcOf(join('app', '_layout.tsx'));
  expect(START.test(s)).toBe(true);
  expect(START.test(s.replace('return startSlotSync(AsyncStorage, userId);', ''))).toBe(false);
  expect(START.test(s.replace('if (!signedIn) return;', 'if (!signedIn || true) return;'))).toBe(false);
  expect(START.test(s.replace('await measureStore.open(AsyncStorage, userId);', ''))).toBe(false);
  expect(START.test(cut(s, /void flushMeasures\(\)\.catch\(\(\) => undefined\);\s*return startSlotSync/, 'return startSlotSync'))).toBe(false);
});

// 다크 머리 제목(2026-12-06 실기기) — 내비 헤더는 테마의 dark로 라이트 · 다크를 정하는데(useHeaderConfigProps 366행) 이 앱엔 테마가 없어 늘 light였다:
// 다크에서도 머리만 라이트라 DynamicColorIOS 제목이 라이트 ink(검은 글)로 바탕에 묻혔다. 머리를 쓰는 화면은 모두 지금 모드를 넘긴다.
test('다크 머리 · 머리를 쓰는 스택 화면은 headerUserInterfaceStyle에 지금 모드를 넘긴다(빼면 잡힌다)', () => {
  const s = srcOf(join('app', '_layout.tsx'));
  const HEAD = /const head = \{ \.\.\.stacked, headerUserInterfaceStyle: scheme \} as const;/;
  const uses = (t: string) => (t.match(/options=\{head\}/g) ?? []).length;
  expect(HEAD.test(s)).toBe(true);
  expect(uses(s)).toBe(5); // 1.4.0 응원 화면 tip도 head를 쓴다(개수 갱신 — 약화 아님)
  expect(s.includes('options={stacked}')).toBe(false);
  expect(HEAD.test(cut(s, ', headerUserInterfaceStyle: scheme', ''))).toBe(false);
  expect(uses(cut(s, 'name="margin/[bookId]" options={head}', 'name="margin/[bookId]" options={stacked}'))).toBe(4);
  // 새 쌓는 화면을 `options={{ ...stacked, … }}`로 넣어도 모드 칸이 빠진다 — stacked를 펴는 곳은 head 한 곳뿐(리뷰 Minor 2 · M5)
  const spreads = (t: string) => (t.match(/\.\.\.stacked\b/g) ?? []).length;
  expect(spreads(s)).toBe(1);
  const added = cut(s, '<Stack.Screen name="account-delete" options={head} />', `<Stack.Screen name="account-delete" options={head} />\n<Stack.Screen name="x" options={{ ...stacked, title: 'x' }} />`);
  expect(spreads(added)).toBe(2);
});

/** 음성 대조용 돌연변이 — 심기가 실제로 들어갔는지 먼저 본다(줄 끝이 CRLF라 안 들어가면 늘 초록) */
function cut(s: string, from: string | RegExp, to: string): string {
  const m = s.replace(from, to);
  expect(m).not.toBe(s);
  return m;
}

// 타이머 오프라인 T2(REQ-359) — 보낼 측정이 있고 앱이 앞에 있으면 루트가 20초마다 보낸다(로그인 동안 · 화면과 무관)
const RETRY = /useEffect\(\(\) => \{\s*if \(!signedIn\) return;\s*const id = setInterval\(\(\) => \{\s*const s = measureStore\.get\(\);\s*if \(AppState\.currentState === 'active' && s && pending\(s\.ledger\)\.length > 0\) void flushMeasures\(\)\.catch\(\(\) => undefined\);\s*\}, RETRY_MS\);\s*return \(\) => clearInterval\(id\);\s*\}, \[signedIn\]\);/;
test('REQ-359 · 루트가 로그인 동안 보낼 측정이 있으면 앞에 있을 때 20초마다 보낸다(빼면 잡힌다)', () => {
  const s = srcOf(join('app', '_layout.tsx'));
  expect(RETRY.test(s)).toBe(true);
  expect(RETRY.test(cut(s, "AppState.currentState === 'active' && ", ''))).toBe(false);
  expect(RETRY.test(cut(s, '}, RETRY_MS);', '}, 600_000);'))).toBe(false);
  expect(RETRY.test(cut(s, 'pending(s.ledger).length > 0', 'true'))).toBe(false);
});

// 타이머 오프라인 T0 리뷰 — 로그아웃 · 탈퇴는 측정 가게를 닫고(줄에 선 쓰기를 기다리고) 나서 칸을 지운다 · 로그인 화면이 되면 표면 맞추기를 끄고 가게를 닫는다(REQ-364).
// 빠지면 늦게 온 대시보드 응답이 지운 timer 칸을 되살려 로그아웃한 기기에 책 제목 · 오늘 시간이 남는다.
const CLOSE_THEN_CLEAR = /clearDrafts: async \(\) => \{\s*await measureStore\.close\(\);[^}]*clearAll\(/;
const SIGNED_OUT = /if \(!v\) \{\s*stopSurfaceSync\(\);\s*void measureStore\.close\(\);/;
test('REQ-364 · 로그아웃 · 탈퇴는 가게를 닫은 뒤 칸을 지우고, 루트는 로그인 화면이 되면 표면 맞추기를 끄고 가게를 닫는다(빼면 잡힌다)', () => {
  for (const rel of [join('app', '(tabs)', 'settings.tsx'), join('app', 'account-delete.tsx')]) {
    const s = srcOf(rel);
    expect(CLOSE_THEN_CLEAR.test(s)).toBe(true);
    expect(CLOSE_THEN_CLEAR.test(s.replace('await measureStore.close();', ''))).toBe(false);
  }
  const root = srcOf(join('app', '_layout.tsx'));
  expect(SIGNED_OUT.test(root)).toBe(true);
  expect(SIGNED_OUT.test(root.replace('void measureStore.close();', ''))).toBe(false);
  expect(SIGNED_OUT.test(root.replace('stopSurfaceSync();', ''))).toBe(false);
});

// 타이머 오프라인 T0 기기 확인(2026-11-03) — [측정 종료]는 누를 때 이전 안내를 지운다. 안 지우면 오프라인 실패 띠가 다음 정지 성공 뒤에도 남는다.
// 화면은 하니스가 렌더하지 않아 처리기 모양을 잠근다 — 위젯 [측정 종료] · Option+P도 같은 처리기를 부른다.
// 타이머 오프라인 T2 — 첫 줄에 시간 문(gate — REQ-372)이 붙었다. 문은 아래 WIRES가 따로 잠그고, 여기는 「지운다」만 본다(정규식은 그 한 군데만 넓혔다).
const STOP_CLEARS = /async function stop\(\) \{\s*if \(busy(?: \|\| !gate\(\))?\) return;\s*setBusy\(true\);\s*setNotice\(null\);\s*const r = await stopMeasure\(/;
test('기기 확인 2026-11-03 · 홈 · 공부의 [측정 종료]는 이전 안내를 지우고 시작한다(옛 홈 꼴을 심으면 잡힌다)', () => {
  for (const rel of [join('app', '(tabs)', 'index.tsx'), join('components', 'Study.tsx')]) {
    expect(STOP_CLEARS.test(srcOf(rel))).toBe(true);
  }
  const old = 'async function stop() {\n    if (busy) return;\n    setBusy(true);\n    const r = await stopMeasure({ stop: reading.stop, reload: load });';
  expect(STOP_CLEARS.test(old)).toBe(false);
  // T2 꼴에서 지우기를 빼도 잡힌다
  const t2 = srcOf(join('app', '(tabs)', 'index.tsx'));
  const t2Mutant = t2.replace(/(async function stop\(\) \{\s*if \(busy \|\| !gate\(\)\) return;\s*setBusy\(true\);)\s*setNotice\(null\);/, '$1');
  expect(t2Mutant).not.toBe(t2);
  expect(STOP_CLEARS.test(t2Mutant)).toBe(false);
});

// A1 리뷰 2 · 8 — 쪽지 지우기(확인 창 · 서버 지우기 · 기기 칸 지우기)는 한 곳(NoteRow.confirmRemoveNote)을 책 화면 · 서재가 같이 쓴다.
test('A1 리뷰 2 · 서재 「책 없는 여백」 줄도 지운다 — 확인 창은 한 곳 · 책 화면과 서재가 같이 부른다(복붙 · 빠짐을 심으면 잡힌다)', () => {
  const dialogs = (all: { rel: string; text: string }[]) => all.filter((f) => !f.rel.startsWith(SELF) && stripComments(f.text).includes("'이 여백을 지울까요?'")).map((f) => f.rel);
  expect(dialogs(ALL)).toEqual([join('components', 'NoteRow.tsx')]);
  expect(dialogs([...ALL, { rel: BOOK, text: "Alert.alert('이 여백을 지울까요?', '지우면 되돌릴 수 없어요')" }])).toHaveLength(2);
  const wired = (s: string) => count(s, 'onDelete={() => confirmRemoveNote(');
  expect(wired(srcOf(BOOK))).toBe(1);
  expect(wired(srcOf(LIBRARY))).toBe(1);
  expect(wired('<NoteRow key={m.id} m={m} source onPress={() => router.push(noteHref(null, m.id))} />')).toBe(0);
});

// A1 리뷰 4 — 서재에서 연 쪽지의 「여백을 남겼어요」 표시는 서재가 소비만 한다(알림 화면은 홈 · 책 — F1 §4.4-7). 안 하면 나중에 엉뚱한 화면에 뜬다.
test('A1 리뷰 4 · 서재 포커스가 savedNotice를 소비한다 · 알림은 띄우지 않는다(빼면 잡힌다)', () => {
  const focus = (s: string) => bodyOf(s, 'useFocusEffect(');
  const lib = focus(srcOf(LIBRARY));
  expect(lib).toContain('savedNotice.take()');
  expect(lib).not.toContain('여백을 남겼어요');
  expect(focus('useFocusEffect(useCallback(() => { void load(); }, [load]))')).not.toContain('savedNotice.take()');
});

// REQ-221 — 질문 고르기(pick)는 생각 칸을 건드리지 않는다: 칸 패치는 lib pickPatch(키 focus뿐 — questions.test)만, 본문엔 생각 칸을 바꾸는 호출 0(A1 리뷰 3).
// 화면 edit(…) 호출은 잡고, 칸 패치(sync.current?.edit(id, pickPatch(q)))는 앞의 「.」로 뺀다(재리뷰 D)
// 여백 채팅 PR-3 — 차례 문서(docRef · applyDoc · 차례 함수)와 칸의 turns · unsent 키를 더했다(설계 2026-12-13 §6 ② · REQ-729 ①). 옛 갈래는 둔다
const PICK_WRITES =
  /applyText\(|setThoughtText\(|setQuoteText\(|setInitial\(|(?:textRef|quoteRef)\.current\s*(?:\+=|=(?!=))|(?<![.\w])edit\(|\b(?:body|title)\s*:|[{,]\s*(?:body|title)\s*[,}]|setNativeProps\(|applyDoc\(|setDoc\(|editTurn\(|withTyped\(|sendTurn\(|docRef\.current(?:\.\w+)*\s*(?:\+=|=(?!=))|\b(?:turns|unsent)\s*:|[{,]\s*(?:turns|unsent)\s*[,}]/;
test('REQ-221 · 쪽지 화면 pick 본문에 생각 칸을 바꾸는 호출이 없다 · 칸 패치는 pickPatch(질문 글자를 생각에 넣는 꼴을 심으면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const pick = bodyOf(s, 'function pick(');
  expect(pick).toContain('pickPatch(q)');
  expect(PICK_WRITES.test(pick)).toBe(false);
  // 양성 대조(G221d · G221c) — 실제 pick 본문에 심어 같은 검사를 돌린다
  const planted = (line: string) => bodyOf(s.replace('function pick(q: Question) {', `function pick(q: Question) {\n    ${line}`), 'function pick(');
  expect(PICK_WRITES.test(planted('applyText({ quote: quoteRef.current, text: textRef.current + q.text });'))).toBe(true);
  expect(PICK_WRITES.test(planted('void sync.current?.edit(id, { ...pickPatch(q), body: textRef.current + q.text });'))).toBe(true);
  expect(PICK_WRITES.test(planted('textRef.current = textRef.current + q.text;'))).toBe(true);
  // 재리뷰 D — 넓힌 꼴들
  for (const line of [
    'textRef.current += q.text;',
    'quoteRef.current = q.text;',
    'edit({ text: textRef.current + q.text });',
    'void sync.current?.edit(id, { ...pickPatch(q), title: q.text });',
    'setQuoteText(q.text);',
    'textInput.current?.setNativeProps({ text: q.text });',
    'void sync.current?.edit(id, { ...pickPatch(q), body });', // 3차 6 — 단축 속성
    'void sync.current?.edit(id, { title, ...pickPatch(q) });',
    // 여백 채팅 PR-3 — 차례 문서 꼴(설계 §6 ②)
    "applyDoc(withTyped(docRef.current, 'unsent', docRef.current.unsent + q.text));",
    'docRef.current.unsent += q.text;',
    'void sync.current?.edit(id, { ...pickPatch(q), unsent: q.text });',
    'applyDoc(sendTurn({ ...docRef.current, unsent: q.text }, log, q.text));',
  ]) expect([line, PICK_WRITES.test(planted(line))]).toEqual([line, true]);
  expect(planted('x();')).toContain('x();'); // 심기가 실제로 들어갔다
});

// A1 리뷰 13 — runAi는 singleFlight 잠금 안에서 돈다(새 쪽지 첫 POST 중 두 번 눌러도 AI 요청 하나).
test('A1 리뷰 13 · runAi는 한 번에 하나(aiOnce) 안에서 돈다(빼면 잡힌다)', () => {
  const locked = (s: string) => /function runAi\([^)]*\)\s*\{\s*return aiOnce\(async \(\) => \{/.test(s) && /const aiOnce = useRef\(singleFlight\(\)\)\.current;/.test(s);
  expect(locked(srcOf(NOTE))).toBe(true);
  expect(locked('async function runAi(step: Step, f: string | null, consented = false) {\n    if (waiting) return;')).toBe(false);
});

// A1 리뷰 11 — 자동저장 응답 비교는 Java strip 집합(keptBody)으로. JS trim() 비교로 되돌리면 잡힌다.
// 여백 채팅 PR-3 — 차례까지 대조하는 keptDoc(안에서 keptBody · keptTurns — marginSave.test)으로 옮겼다(설계 §6 ②)
test('A1 리뷰 11 · 쪽지 화면 put 어댑터는 keptDoc으로 비교한다(trim 비교를 심으면 잡힌다)', () => {
  const uses = (s: string) => s.includes('return { ...toDoc(v), ...keptDoc(b, v) };') && !/v\.text === b\.body\.trim\(\)/.test(s);
  expect(uses(srcOf(NOTE))).toBe(true);
  expect(uses("return { ...toDoc(v), body: v.text === b.body.trim() ? b.body : v.text };")).toBe(false);
});

// 재리뷰 B — createFirst가 noteId를 세운 뒤 adopt를 기다리는 사이에 save()가 불리면 id 칸이 아직 없어 거짓 「저장하지 못했어요」가 난다.
// 만드는 중이면 그 약속(createFirst는 진행 중이면 같은 약속)을 기다린다.
test('재리뷰 B · save는 만드는 중이면 flush 대신 createFirst를 기다린다(옛 꼴을 심으면 잡힌다)', () => {
  // 3차 1 — 만든 뒤 「만드는 동안 더 쓴 것」을 flush까지 해야 AI가 그 PUT 뒤의 판으로 나간다(v1 REQ-36 「비우기 → 그 revision으로 /ai」).
  // POST 중(id === null) · adopt 창(creating) 둘 다 같은 갈래다. not-dirty면 flush는 PUT 없이 칸의 판(= takeTheirs가 넣은 서버 판)을 돌려준다.
  // 4차 — 만드는 동안 다 지웠으면 flush하지 않는다(빈 PUT → 서버 400 오류 알림). 떠날 때 runLeave가 지운다.
  const waits = (s: string) =>
    /const r =\s*id === null \|\| creating\.current\s*\?\s*await createFirst\(\)\.then\(\(c\) =>\s*\(c\.kind === 'saved' && noteId\.current !== null && !shouldDiscard\(\{ title: quoteRef\.current, body: noteText\(\), rounds: roundsRef\.current \}\)\s*\? s\.flush\(noteId\.current, opts\)\s*: c\),?\s*\)\s*:\s*await s\.flush\(id, opts\);/.test(
      bodyOf(s, 'async function save('),
    );
  expect(waits(srcOf(NOTE))).toBe(true);
  expect(waits('async function save(opts) {\n    const r = id === null ? await createFirst() : await s.flush(id, opts);\n  }')).toBe(false); // B 전
  expect(waits('async function save(opts) {\n    const r = id === null || creating.current ? await createFirst() : await s.flush(id, opts);\n  }')).toBe(false); // 67026ad6(만든 뒤 flush 없음)
  expect(
    waits(
      "async function save(opts) {\n    const r =\n      id === null || creating.current\n        ? await createFirst().then((c) => (c.kind === 'saved' && noteId.current !== null ? s.flush(noteId.current, opts) : c))\n        : await s.flush(id, opts);\n  }",
    ),
  ).toBe(false); // 2ff8b9af(빈 쪽지 재판정 없음)
});

// 재리뷰 G2 — 공용 지우기가 기기 칸을 지우려면 userId를 넘겨야 한다(null이면 칸이 남는다).
test('재리뷰 G2 · confirmRemoveNote는 deleteNote에 userId를 넘긴다(null을 심으면 잡힌다)', () => {
  const passes = (s: string) => count(bodyOf(s, 'export function confirmRemoveNote('), 'deleteNote(AsyncStorage, userId, id)') === 1;
  const s = srcOf(join('components', 'NoteRow.tsx'));
  expect(passes(s)).toBe(true);
  const mutated = s.replace('deleteNote(AsyncStorage, userId, id)', 'deleteNote(AsyncStorage, null, id)');
  expect(mutated).not.toBe(s);
  expect(passes(mutated)).toBe(false);
});

// A1 리뷰 15 — 화면이 lib 판정을 쓰는가(돌연변이 M2b · M3d · M7b · M9b · M10b가 살던 자리). 각 줄에 리뷰 때 돌연변이를 실제 소스에 심어 양성 대조.
const WIRES: { id: string; rel: string; needle: string; n: number; mutant: string }[] = [
  { id: 'M2b 옮긴 문장 칸 = hasQuoteField', rel: NOTE, needle: 'hasQuoteField(v)', n: 1, mutant: 'v.bookId !== null' },
  // M3d(C2 띠 = quoteOnlyBand)는 여백 채팅 PR-3에서 은퇴 — 옮긴 문장만 있는 쪽지는 「질문 받기」 단추(askButton · REQ-734 chat.test)가 잇는다
  // 여백 오프라인 열기에서 재료 처리를 takeMaterials 한 곳으로 모았다(n 2 → 1 — 새 쪽지 머리는 캐시 머리 cachedHead가 먼저 그린다)
  { id: 'M7b 내보내기 책 줄 = bookSourceLine(재료 — takeMaterials 한 곳)', rel: NOTE, needle: 'bookSourceLine(m.book)', n: 1, mutant: 'null' },
  { id: 'M9b AI 배지 = noteRow().ai', rel: join('components', 'NoteRow.tsx'), needle: 'r.ai ?', n: 1, mutant: 'true ?' },
  { id: 'M10b 책 없는 여백 = bookless 결과', rel: LIBRARY, needle: '.then(setBookless', n: 1, mutant: '.then(() => setBookless([])' },
  // 타이머 오프라인 T2 — 시작 · 정지의 시간 문(REQ-372) · 다른 모드 재는 중 판정(REQ-357 — 보이는 대시보드) · 위젯 판정 계기(REQ-370)
  { id: 'REQ-372 홈 시작 · 정지 = gate()', rel: join('app', '(tabs)', 'index.tsx'), needle: 'if (busy || !gate()) return;', n: 2, mutant: 'if (busy) return;' },
  { id: 'REQ-372 공부 시작 · 정지 = gate()', rel: join('components', 'Study.tsx'), needle: 'if (busy || !gate()) return;', n: 2, mutant: 'if (busy) return;' },
  { id: 'REQ-357 홈 시작 막힘 = 보이는 공부 측정', rel: join('app', '(tabs)', 'index.tsx'), needle: 'blocked: !!dash?.study.hasActiveSession', n: 1, mutant: 'blocked: false' },
  { id: 'REQ-357 공부 시작 막힘 = 보이는 독서 측정', rel: join('components', 'Study.tsx'), needle: 'blocked: !!dash?.hasActiveSession', n: 1, mutant: 'blocked: false' },
  { id: 'REQ-370 홈 위젯 판정 = 보이는 대시보드', rel: join('app', '(tabs)', 'index.tsx'), needle: 'ready: dash !== null', n: 1, mutant: 'ready: true' },
  { id: 'REQ-370 공부 위젯 판정 = 보이는 대시보드', rel: join('components', 'Study.tsx'), needle: 'ready: dash !== null', n: 1, mutant: 'ready: true' },
  // 로그아웃 확인은 기기 원장(진행 중 · 보낼 측정)도 센다 — 서버가 모르는 측정이 확인 없이 지워지지 않게(REQ-364 · D6 문구)
  { id: 'REQ-364 로그아웃 확인 = 원장 isDirty', rel: join('app', '(tabs)', 'settings.tsx'), needle: '(isDirty(measureStore.get()?.ledger) ? 1 : 0)', n: 1, mutant: '0' },
  { id: 'REQ-364 로그아웃 확인 문구(D6)', rel: join('app', '(tabs)', 'settings.tsx'), needle: "'이 기기에만 있는 저장 안 된 글이나 측정 기록이 있어요 — 로그아웃하면 지워져요'", n: 1, mutant: "'이 기기에만 있는 저장 안 된 글이 있어요 — 로그아웃하면 지워져요'" },
  // T2 리뷰 반영 — 기기 확인만이 가르던 연결(돌연변이 M2 · M9 · M11 · M8b · M24가 살던 자리)
  {
    id: 'REQ-364 로그아웃 확인은 보내기를 기다리지 않는다(세기만)',
    rel: join('app', '(tabs)', 'settings.tsx'),
    needle: 'pending: async () => (userId === null ? 0 : await pendingAll(AsyncStorage, userId)) + (isDirty(measureStore.get()?.ledger) ? 1 : 0),',
    n: 1,
    mutant: 'pending: async () => (await flushMeasures().catch(() => undefined), userId === null ? 0 : await pendingAll(AsyncStorage, userId)) + (isDirty(measureStore.get()?.ledger) ? 1 : 0),',
  },
  { id: 'REQ-370 위젯 요청이 걸리는 순간 판정 = version 구독', rel: join('lib', 'useWidgetIntent.ts'), needle: 'useSyncExternalStore(widgetIntent.subscribe, widgetIntent.version)', n: 1, mutant: '0' },
  { id: 'REQ-370 위젯 판정 효과 계기에 version', rel: join('lib', 'useWidgetIntent.ts'), needle: '}, [version, p.ready, focused, p.covered]);', n: 1, mutant: '}, [p.ready, focused, p.covered]);' },
  { id: 'REQ-366 포커스된 측정 탭만 알림을 가져간다', rel: join('lib', 'useMeasureDashboard.ts'), needle: 'if (!focused) return;', n: 1, mutant: '' },
  { id: 'REQ-372 훅의 시간 문 = TOGGLE_GAP_MS', rel: join('lib', 'useMeasureDashboard.ts'), needle: 'repeatGate(TOGGLE_GAP_MS)', n: 1, mutant: 'repeatGate(0)' },
  { id: 'REQ-378 화면 보이는 값 = confirmedOf(가게)', rel: join('lib', 'useMeasureDashboard.ts'), needle: 'confirmedOf(snap)', n: 1, mutant: 'true' },
  // 여백 오프라인 열기(설계 2026-11-10 §8 T7) — 쪽지 화면이 오프라인 갈래를 실제로 쓰는가
  { id: 'REQ-392 오프라인 열기 알림', rel: NOTE, needle: 'setNotice({ message: OFFLINE_OPEN })', n: 1, mutant: '' },
  { id: 'REQ-393 질문 끄기 입력', rel: NOTE, needle: 'offline: route.noteId !== null && note === null', n: 1, mutant: 'offline: false' },
  // 여백 채팅 PR-3 — 꺼진 단추 힌트는 askButton이 낸다(설계 §6 ②) · 화면은 askButton 한 곳으로 단추를 그린다
  { id: 'REQ-393 꺼진 단추 힌트', rel: join('lib', 'chat.ts'), needle: "hint: '인터넷에 연결된 뒤 쪽지를 다시 열면 켜져요'", n: 1, mutant: 'hint: null' },
  { id: 'REQ-393 · 733 · 734 질문 받기 단추 = askButton', rel: NOTE, needle: 'askButton(', n: 1, mutant: 'null && (' },
  // 기기 확인 U-490 — 비제어 multiline은 iOS에서 스스로 자라지 않았고, 높이를 박으면 onContentSizeChange도 안 온다(새 아키텍처):
  // 숨은 거울 글의 onLayout 높이를 composerHeight로 넘긴다
  { id: 'REQ-735 입력칸 내용 높이 = 거울 글 onLayout', rel: join('components', 'Composer.tsx'), needle: 'onLayout={(e) => setContentH(e.nativeEvent.layout.height)}', n: 1, mutant: '' },
  // 빈 칸이면 자리글자로 잰다 — 큰 글자에서 두 줄로 꺾이는 자리글자가 한 줄 높이에 잘리지 않게(옛 onContentSizeChange도 자리글자 크기를 최소로 삼았다)
  { id: 'REQ-735 거울 글 = 입력칸 글(mirrorText) · 빈 칸은 자리글자', rel: join('components', 'Composer.tsx'), needle: '{mirrorText(p.typed) || p.placeholder}', n: 1, mutant: '{mirrorText(p.typed)}' },
  { id: 'REQ-735 입력칸 높이 = composerHeight', rel: join('components', 'Composer.tsx'), needle: 'height: composerHeight(contentH, editing)', n: 1, mutant: 'maxHeight: 156' },
  { id: 'REQ-749 고치는 중엔 대화 목록 숨김(마운트 유지)', rel: NOTE, needle: "display: editing ? 'none' : 'flex'", n: 1, mutant: "display: 'flex'" },
  { id: 'REQ-395 떠날 때 loaded(기기 칸으로 연 쪽지도 판정한다)', rel: NOTE, needle: 'loaded: route.noteId === null || serverRef.current !== null || fromDevice.current', n: 1, mutant: 'loaded: route.noteId === null || serverRef.current !== null' },
  { id: 'REQ-395 떠날 때 device', rel: NOTE, needle: 'device: fromDevice.current && serverRef.current === null', n: 1, mutant: 'device: false' },
  { id: 'REQ-396 오프라인 질문 누름', rel: NOTE, needle: "if (r?.kind === 'offline') setNotice({ message: AI_OFFLINE, tone: 'error' })", n: 1, mutant: '' },
  { id: 'REQ-397 실패 띠 걷기', rel: NOTE, needle: 'setNotice((n) => (n?.message === OFFLINE_SAVE ? null : n))', n: 1, mutant: '' },
  { id: 'REQ-394 셋째 단추', rel: NOTE, needle: "{ text: '둘 다 남기기', isPreferred: true, onPress: () => void resolveConflict('both') }", n: 1, mutant: '' },
  // 여백 오프라인 열기 리뷰 반영(addendum 2026-11-10 §7 T4c · T4e)
  { id: 'REQ-394 둘 다 남기기 갈래(그쪽 불러오기로 떨어지지 않는다)', rel: NOTE, needle: "if (which !== 'theirs') {", n: 1, mutant: "if (which === 'mine') {" },
  { id: 'REQ-394 둘 다 남긴 뒤 알림 = 둘 다 섰을 때만', rel: NOTE, needle: 'if (res.both) setNotice({ message: BOTH_KEPT })', n: 1, mutant: 'setNotice({ message: BOTH_KEPT })' },
  {
    id: 'REQ-394 새 쪽지 만들기 실패 = 덮지 않았다는 저장 실패 문구(서버 문구를 내보내지 않는다)',
    rel: NOTE,
    needle: "if (!res.ok) setNotice({ message: res.cause instanceof NetworkError ? res.cause.message : SAVE_FAIL, tone: 'error' })",
    n: 1,
    mutant: "if (!res.ok) setNotice({ message: failText(res.cause, SAVE_FAIL), tone: 'error' })",
  },
  { id: 'REQ-399 지운 쪽지에 「여백을 남겼어요」 없음', rel: NOTE, needle: 'edited.current && !gone.current) {', n: 1, mutant: 'edited.current) {' }, // 1.4.0 T3: 한 줄 → 블록(리뷰 요청이 같은 조건 안에 들어왔다 — 돌연변이는 그대로 !gone 빼기)
  // 2차 리뷰 반영(addendum-2 §6.F — R24 · R25). 문구 글자는 잠그지 않는다
  { id: 'REQ-399 지운 쪽지 표시의 처음 값(거짓)', rel: NOTE, needle: 'const gone = useRef(false);', n: 1, mutant: 'const gone = useRef(true);' },
  { id: 'REQ-399 지운 쪽지 알림의 돌아가기 단추', rel: NOTE, needle: 'onPress: () => router.back() } };', n: 1, mutant: '};' },
  // 책생글 A2 — 홈 박스 · 서재 목표 줄 · 블로그 칸 · 책 화면 [읽기 시작](앱 하니스는 화면을 렌더하지 않는다 — 연결은 이 줄들이 잠근다)
  { id: 'REQ-270 홈 박스(측정 전) = homeBox(dash, false)', rel: join('app', '(tabs)', 'index.tsx'), needle: 'homeBox(dash, false)', n: 1, mutant: 'homeBox(dash, true)' },
  { id: 'REQ-270 홈 박스(측정 중 — 재는 책) = homeBox(dash, true)', rel: join('app', '(tabs)', 'index.tsx'), needle: 'homeBox(dash, true)', n: 1, mutant: 'homeBox(dash, false)' },
  { id: 'REQ-270 박스 작은 글은 「 / 」에서만 접힌다', rel: join('app', '(tabs)', 'index.tsx'), needle: '{textChunks(text).map(', n: 1, mutant: '{[text].map(' },
  { id: 'REQ-270 박스 VoiceOver 라벨 = boxGoalLabel(「/」를 읽지 않게)', rel: join('app', '(tabs)', 'index.tsx'), needle: 'accessibilityLabel={`${box.title}, ${p.label}`}', n: 1, mutant: 'accessibilityLabel={`${box.title}, ${text}`}' },
  { id: 'REQ-275 박스 [읽기 시작] = 박스 책으로 시작', rel: join('app', '(tabs)', 'index.tsx'), needle: '() => start(rest.bookId, rest.title)', n: 1, mutant: '() => start(null, null)' },
  { id: 'REQ-270 박스 작은 글 = boxGoalText', rel: join('app', '(tabs)', 'index.tsx'), needle: 'boxGoalText(goalArgs)', n: 1, mutant: 'goalStatus(goalArgs)' },
  { id: 'REQ-270 박스 라벨 몫 = boxGoalLabel', rel: join('app', '(tabs)', 'index.tsx'), needle: 'boxGoalLabel(goalArgs)', n: 1, mutant: 'boxGoalText(goalArgs)' },
  { id: 'REQ-272 홈 여백에 글쓰기 = 박스 책(없으면 책 없는 쪽지)', rel: join('app', '(tabs)', 'index.tsx'), needle: 'router.push(noteHref(box?.bookId ?? null))', n: 1, mutant: 'router.push(`/margin/${box?.bookId}`)' },
  { id: 'REQ-274 측정 단추 · ⌥P · 위젯 = measureButton 하나', rel: join('app', '(tabs)', 'index.tsx'), needle: 'button: measureButton', n: 2, mutant: 'button: null' },
  { id: 'REQ-273 홈 블로그 = 최신 3편 · 못 읽으면 null', rel: join('app', '(tabs)', 'index.tsx'), needle: 'blog.posts(3).then((r) => setPosts(r.posts), () => setPosts(null))', n: 1, mutant: 'blog.posts(20).then((r) => setPosts(r.posts), () => setPosts(null))' },
  { id: 'REQ-273 블로그 칸 = blogSection', rel: join('app', '(tabs)', 'index.tsx'), needle: 'blogSection(posts)', n: 1, mutant: 'blogSection([])' },
  {
    id: 'REQ-273 블로그 줄 = 제목 + 「이름 · 날짜」 · 누르면 그 글',
    rel: join('app', '(tabs)', 'index.tsx'),
    needle: '<Row key={r.id} title={r.title} meta={r.meta} onPress={() => router.push(`/blog/${r.id}`)} />',
    n: 1,
    mutant: '<Row key={r.id} title={r.title} onPress={() => router.push(`/blog/${r.id}`)} />',
  },
  { id: 'REQ-271 서재 목표 줄 = libraryGoalLine', rel: LIBRARY, needle: 'libraryGoalLine(', n: 1, mutant: 'goalStatus(' },
  { id: 'REQ-275 책 화면 읽기 시작 = startFromBook', rel: BOOK, needle: 'await startFromBook({ store: measureStore, load: loadDashboard }, book)', n: 1, mutant: '({ started: false })' },
  { id: 'REQ-275 시작하면 홈으로', rel: BOOK, needle: "else if (r.started) router.dismissTo('/')", n: 1, mutant: 'else if (r.started) undefined' },
  // 여백 채팅 PR-3 리뷰 — 화면 배선 돌연변이 R1 · R2 · R7 · R8 · R9 · R10이 lib 시험을 그대로 통과했다
  { id: 'R9 칸 = slotOf(차례 없는 서버면 옛 글 전체 — REQ-748)', rel: NOTE, needle: "revision: v.revision, ...slotOf(v) });", n: 1, mutant: "revision: v.revision, body: v.unsent ?? '' });" },
  { id: 'R1 내보내기 = 이은 글', rel: NOTE, needle: 'buildNoteExport({ quote: quoteRef.current, quoteSource: source, text: noteText() })', n: 1, mutant: 'buildNoteExport({ quote: quoteRef.current, quoteSource: source, text: docRef.current.unsent })' },
  { id: 'R7 말로 쓰기 = 입력칸 대상 글 끝(REQ-737)', rel: NOTE, needle: 'const before = typedOf(docRef.current, t, quoteRef.current);', n: 1, mutant: 'const before = noteText();' },
  { id: 'R8 보낸 뒤 올빼미 = 이은 글(보낸 직후 unsent는 빈칸)', rel: NOTE, needle: 'quote: quoteRef.current, text: noteText() });', n: 1, mutant: 'quote: quoteRef.current, text: docRef.current.unsent });' },
  { id: 'R10 기다리는 동안 보내기 꺼짐(REQ-731)', rel: NOTE, needle: 'sendOn={canSend({ typed, waiting: waiting !== null, target })}', n: 1, mutant: 'sendOn={canSend({ typed, waiting: false, target })}' },
  { id: 'R2 만드는 동안 더 쓴 것 = 문서 동일성', rel: NOTE, needle: 'docRef.current !== sent.doc) {', n: 1, mutant: 'docRef.current.unsent !== sent.doc.unsent) {' },
  // 동의는 사용자 단위 — 새 쪽지도 재료 응답의 동의를 쓴다(리뷰 Important — 미동의 새 쪽지에 「물어요」를 약속했다)
  { id: '새 쪽지 동의 = 재료 응답 · 동의 응답의 동의', rel: NOTE, needle: 'consent: note?.aiConsent ?? userConsent ?? false,', n: 1, mutant: 'consent: note?.aiConsent ?? false,' },
  { id: '재료 응답의 동의 값을 그대로 넣는다', rel: NOTE, needle: 'setUserConsent(m.aiConsent);', n: 1, mutant: 'setUserConsent(true);' },
  // 책 없는 새 쪽지는 재료를 안 부른다 — 동의 응답(GET /api/app/ai-consent)으로 안다(재리뷰 Minor 1)
  { id: '책 없는 새 쪽지 동의 = 동의 응답의 값', rel: NOTE, needle: 'void account.consent().then((c) => setUserConsent(c.aiConsent), () => undefined);', n: 1, mutant: 'void account.consent().then((c) => setUserConsent(true), () => undefined);' },
  { id: '도구 줄 힌트 = toolHint(§5.4 문구 표)', rel: NOTE, needle: 'const hint = toolHint({ ...aiArgs, editing });', n: 1, mutant: "const hint = editing ? '고친 내용은 바로 저장돼요' : '보내면 올빼미가 이어서 물어요';" },
  // 2026-12-14 기기 확인(설계 §17) — 누르기 = 이어 쓰기 · 길게 누르기 = 고치기 · 오프라인 질문 기록 사본. CHAT_TURNS 상수는 아래(:1420)라 여기선 경로를 직접 쓴다(TDZ)
  { id: 'REQ-752 내 차례 누르기 = 입력칸 끝으로(이어 쓰기)', rel: NOTE, needle: 'onPress={focusEnd}', n: 1, mutant: 'onPress={() => retarget(it.index)}' },
  { id: 'REQ-753 내 차례 길게 누르기 = 고치기', rel: NOTE, needle: 'onEdit={() => retarget(it.index)}', n: 1, mutant: 'onEdit={focusEnd}' },
  { id: 'REQ-753 길게 누르기는 onEdit', rel: join('components', 'ChatTurns.tsx'), needle: 'onLongPress={p.onEdit}', n: 1, mutant: 'onLongPress={p.onPress}' },
  { id: 'REQ-753 누르기는 onPress(옮긴 문장 · 내 차례)', rel: join('components', 'ChatTurns.tsx'), needle: 'onPress={p.onPress}', n: 2, mutant: 'onPress={p.onEdit}' },
  { id: 'REQ-753 VoiceOver 작업 「고치기」는 onEdit', rel: join('components', 'ChatTurns.tsx'), needle: "e.nativeEvent.actionName === 'edit' && p.onEdit()", n: 1, mutant: "e.nativeEvent.actionName === 'edit' && p.onPress()" },
  {
    id: 'REQ-753 기다리는 중엔 작업 「고치기」가 없다',
    rel: join('components', 'ChatTurns.tsx'),
    needle: "accessibilityActions={p.disabled ? undefined : [{ name: 'edit', label: '고치기' }]}",
    n: 1,
    mutant: "accessibilityActions={[{ name: 'edit', label: '고치기' }]}",
  },
  { id: 'REQ-754 오프라인 열기는 기기 사본을 읽는다', rel: NOTE, needle: 'if (!v) setKeptLog(await deviceLog(AsyncStorage, userId, id));', n: 1, mutant: '' },
  { id: 'REQ-754 그리기는 사본 질문 기록도 쓴다', rel: NOTE, needle: 'const log = note?.questions ?? keptLog ?? { rounds: [] };', n: 1, mutant: 'const log = note?.questions ?? { rounds: [] };' },
  { id: 'REQ-754 보내기 질문 참조도 사본에서', rel: NOTE, needle: 'const log = serverRef.current?.questions ?? keptLog ?? { rounds: [] };', n: 1, mutant: 'const log = serverRef.current?.questions ?? { rounds: [] };' },
  { id: 'REQ-754 서버 질문 기록을 기기 사본으로', rel: NOTE, needle: 'void keepLog(AsyncStorage, userIdRef.current, note.id, note.questions);', n: 1, mutant: '' },
  // 리뷰 minor — 「이어진 질문」 줄은 지난 FOLLOW 라운드에도(Q6 (나)) · 밑줄은 그 차례에만
  { id: 'REQ-716 이어진 질문 줄 = 차례마다 aboutOf', rel: NOTE, needle: 'about={aboutOf(log, it.round, doc, focus)}', n: 1, mutant: 'about={it.round === rounds - 1 ? aboutOf(log, it.round, doc, focus) : null}' },
  { id: 'REQ-716 밑줄 = hitOf의 그 차례만', rel: NOTE, needle: 'hit={hit?.turn === it.index ? hit : null}', n: 1, mutant: 'hit={null}' },
  // 1.4.0 응원(설계 2026-12-16 §5.3) — 로그인과 무관하게 켤 때 한 번 훑고 갱신을 듣는다. 로그인 시작 effect 밖이라는 것은 위 START 정규식이 본다(본문 고정)
  { id: '응원 REQ-06 _layout은 startIap를 한 번 부른다', rel: join('app', '_layout.tsx'), needle: 'useEffect(() => startIap(), []);', n: 1, mutant: '' },
  // 1.4.0 응원 화면(설계 2026-12-16 §5.4 · §6 T2) — 약속 줄 · 입구 노출 · 구매 판정 · 구매 중 세 줄 잠금
  { id: '응원 R-10 약속 줄 = TIP_NOTE', rel: join('app', 'tip.tsx'), needle: '{TIP_NOTE}', n: 1, mutant: '' },
  { id: '응원 REQ-02 설정 입구 보임 = entryVisible 결과', rel: join('app', '(tabs)', 'settings.tsx'), needle: 'setTipsOn(entryVisible(p))', n: 1, mutant: 'setTipsOn(true)' },
  { id: '응원 REQ-02 설정 입구 줄은 tipsOn일 때만', rel: join('app', '(tabs)', 'settings.tsx'), needle: '{tipsOn ? <Row title={TIP_ENTRY}', n: 1, mutant: '{true ? <Row title={TIP_ENTRY}' },
  { id: '응원 REQ-11 상점 = pickStore(개발 바이너리 · 플래그)', rel: join('lib', 'tip.ts'), needle: 'export const tipStore = pickStore(__DEV__, process.env.EXPO_PUBLIC_DUMMY_BLOG);', n: 1, mutant: 'export const tipStore = DUMMY_STORE;' },
  { id: '응원 REQ-03 줄 누름 = buyTip(끝내기 · 상태)', rel: join('app', 'tip.tsx'), needle: 'await buyTip(tipStore, id)', n: 1, mutant: "'thanks' as TipState" },
  { id: '응원 구매 중 세 줄 잠금', rel: join('app', 'tip.tsx'), needle: 'disabled={busy}', n: 1, mutant: 'disabled={false}' },
  { id: '응원 두 번 누름 막기 · 검사', rel: join('app', 'tip.tsx'), needle: 'if (lock.current) return;', n: 1, mutant: '' },
  { id: '응원 두 번 누름 막기 · 걸기', rel: join('app', 'tip.tsx'), needle: 'lock.current = true;', n: 1, mutant: '' },
  { id: '응원 두 번 누름 막기 · 풀기', rel: join('app', 'tip.tsx'), needle: 'lock.current = false;', n: 1, mutant: '' },
  // 1.4.0 유입(설계 2026-12-16 §5.7 · §5.8 · T3) — 출처 줄은 공유 시트 자리에서만 · 리뷰 요청은 새 쪽지 · 남기고 나옴 · 홈 정지 세 자리
  { id: '응원 REQ-12 내보내기 = withCredit(buildNoteExport(…), 스위치)', rel: NOTE, needle: 'withCredit(buildNoteExport(', n: 1, mutant: '(buildNoteExport(' },
  { id: '응원 REQ-12 출처 스위치 = 기기 칸 creditOn()', rel: NOTE, needle: 'await creditOn(AsyncStorage))', n: 1, mutant: 'false)' },
  { id: '응원 REQ-12 설정 스위치 줄', rel: join('app', '(tabs)', 'settings.tsx'), needle: '<SwitchRow label="내보낼 때 출처 붙이기" value={credit}', n: 1, mutant: '' },
  { id: '응원 REQ-14 새 쪽지 수 = createFirst 성공 뒤 noteMade', rel: NOTE, needle: 'void noteMade();', n: 1, mutant: '' },
  { id: '응원 REQ-14 쪽지 남기고 나올 때 리뷰 요청', rel: NOTE, needle: 'void maybeAskReview(0);', n: 1, mutant: '' },
  { id: '응원 REQ-14 홈 정지 성공 뒤 리뷰 요청(목표 연속)', rel: join('app', '(tabs)', 'index.tsx'), needle: 'void maybeAskReview(progress?.streak ?? 0);', n: 1, mutant: 'void maybeAskReview(0);' },
  { id: '응원 REQ-14 홈 리뷰 요청은 정지 성공 갈래만', rel: join('app', '(tabs)', 'index.tsx'), needle: 'if (!r.error) void maybeAskReview(', n: 1, mutant: 'void maybeAskReview(' },
  // T3 PR 리뷰 — 설정 스위치의 쓰기 쪽(켬 = '1' · 꺼짐 = '0' — creditOn이 '1'만 켬으로 읽는다) · 누름이 쓰기에 닿는다
  { id: "응원 REQ-12 설정 스위치 쓰기 = 켬 '1' · 끔 '0'", rel: join('app', '(tabs)', 'settings.tsx'), needle: "AsyncStorage.setItem(CREDIT_KEY, on ? '1' : '0')", n: 1, mutant: "AsyncStorage.setItem(CREDIT_KEY, on ? 'true' : 'false')" },
  { id: '응원 REQ-12 설정 스위치 누름 = setCreditOn(v)', rel: join('app', '(tabs)', 'settings.tsx'), needle: 'onChange={(v) => void setCreditOn(v)}', n: 1, mutant: 'onChange={() => undefined}' },
];

// T3 PR 리뷰 — 패키지 JS(expo-store-review)는 import 때 requireNativeModule로 던진다. 모듈이 없는 바이너리(1.4.0 전 개발 클라이언트)에서
// 홈 · 쪽지가 빨간 화면이 되지 않게, 앱 소스는 그 패키지를 값으로 읽지 않고 lib/reviewAsk.ts가 네이티브 모듈을 선택으로 한 번만 읽는다(말로 쓰기 REQ-513과 같은 꼴)
const REVIEW_ASK = join('lib', 'reviewAsk.ts');
const RV_VALUE = /\b(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s+['"]expo-store-review[^'"]*['"]|\bimport\s+['"]expo-store-review|\brequire\(\s*['"]expo-store-review|\bimport\(\s*['"]expo-store-review/;
const RV_REQUIRED = /\brequireNativeModule(?:<[^>]*>)?\(\s*['"]ExpoStoreReview['"]/;
const RV_OPTIONAL = /requireOptionalNativeModule(?:<[^>]*>)?\(\s*['"]ExpoStoreReview['"]/g;
const reviewModuleOk = (all: { rel: string; text: string }[]) => {
  const src = all.filter((f) => !f.rel.startsWith(SELF) && !f.rel.endsWith('.test.ts')).map((f) => ({ rel: f.rel, s: stripComments(f.text) }));
  const optional = src.flatMap((f) => (f.s.match(RV_OPTIONAL) ?? []).map(() => f.rel));
  return src.every((f) => !RV_VALUE.test(f.s) && !RV_REQUIRED.test(f.s)) && optional.length === 1 && optional[0] === REVIEW_ASK;
};
test("응원 REQ-15 · 리뷰 모듈이 없는 바이너리에서도 홈 · 쪽지가 뜬다 — 앱 소스에 expo-store-review 값 import 0 · requireOptionalNativeModule('ExpoStoreReview')는 lib/reviewAsk.ts에 한 번(심은 견본은 잡힌다)", () => {
  const withRel = (rel: string, f: (t: string) => string) => ALL.map((x) => (x.rel === rel ? { ...x, text: f(x.text) } : x));
  expect(reviewModuleOk(ALL)).toBe(true);
  expect(reviewModuleOk(withRel(REVIEW_ASK, (t) => `import * as StoreReview from 'expo-store-review';\n${t}`))).toBe(false);
  expect(reviewModuleOk(withRel(NOTE, (t) => `${t}\nconst M = require('expo-store-review');`))).toBe(false);
  expect(reviewModuleOk(withRel(REVIEW_ASK, (t) => t.replace('requireOptionalNativeModule<Review>(', 'requireNativeModule<Review>(')))).toBe(false);
  expect(reviewModuleOk(withRel(NOTE, (t) => `${t}\nconst R = requireOptionalNativeModule('ExpoStoreReview');`))).toBe(false); // 두 곳에서 읽는다
  expect(reviewModuleOk(withRel(REVIEW_ASK, (t) => `import type { requestReview } from 'expo-store-review';\n${t}`))).toBe(true); // 음성 대조 — 타입만
  // 하위 경로 — 값 import는 잡고(패키지 JS를 그대로 싣는다) 타입 import는 지나간다
  expect(RV_VALUE.test("import StoreReview from 'expo-store-review/build/ExpoStoreReview';")).toBe(true);
  expect(RV_VALUE.test("import { requestReview } from 'expo-store-review/build/StoreReview';")).toBe(true);
  expect(RV_VALUE.test("import type { requestReview } from 'expo-store-review/build/StoreReview';")).toBe(false);
  expect(reviewModuleOk(withRel(NOTE, (t) => `import StoreReview from 'expo-store-review/build/ExpoStoreReview';\n${t}`))).toBe(false);
  expect(reviewModuleOk(withRel(NOTE, (t) => `import type { requestReview } from 'expo-store-review/build/StoreReview';\n${t}`))).toBe(true);
});

/** head가 나오는 자리마다 그 뒤 첫 여는 글자부터 짝 맞는 닫는 글자까지 — catch · finally 블록과 콜백({ }), .then 인자 전체(( )) */
const blocksAfter = (s: string, head: RegExp, o = '{', c = '}') =>
  [...s.matchAll(new RegExp(head.source, 'g'))].map((m) => {
    const open = s.indexOf(o, m.index! + m[0].length - 1);
    if (open < 0) return '';
    let depth = 0;
    for (let i = open; i < s.length; i++) {
      if (s[i] === o) depth++;
      else if (s[i] === c && --depth === 0) return s.slice(open, i + 1);
    }
    return '';
  });

// T3 PR 리뷰 — 새 쪽지 수는 만들기 요청이 성공했을 때만 센다(설계 「성공한 첫 저장만」). 자리는 add 뒤 · 성공 return 앞이고 catch · finally 안이 아니다.
// try 안 add 바로 뒤(의미가 같은 리팩터)는 지나간다 — 순서 · 갈래 · 「제 문장인가(조건으로 감싸지 않았나)」만 본다
test('응원 REQ-14 · noteMade는 createFirst에서 margins.add 성공 뒤에만 — try 앞 · catch 안 · finally 안 · 약속 콜백 · 조건 감싸기로 옮기면 잡힌다', () => {
  const NOTE_MADE = 'void noteMade();';
  const madeAfterAdd = (t: string) => {
    const b = bodyOf(t, 'function createFirst(');
    const made = b.indexOf(NOTE_MADE);
    const add = b.indexOf('await margins.add(');
    const saved = b.indexOf("return { kind: 'saved'");
    // catch 문 · .catch 콜백 · finally 문 · .finally 콜백 · .then 인자 전체(둘째 인자 = 실패 콜백) 안이면 실패 갈래 또는 늘 도는 갈래
    const inFailOrAlways =
      blocksAfter(b, /\bcatch\b|\bfinally\b/).some((x) => x.includes(NOTE_MADE)) || blocksAfter(b, /\.then\b/, '(', ')').some((x) => x.includes(NOTE_MADE));
    const ownStatement = /[;}]\s*$/.test(b.slice(0, made)); // 바로 앞이 문장 끝 — if (…) 로 감싸면(한 줄 · 블록) 잡힌다
    return count(b, NOTE_MADE) === 1 && add >= 0 && made > add && saved > made && !inFailOrAlways && ownStatement;
  };
  const note = srcOf(NOTE);
  const without = cut(note, NOTE_MADE, '');
  expect(madeAfterAdd(note)).toBe(true);
  expect(madeAfterAdd(cut(without, 'let v: MarginView;', `let v: MarginView; ${NOTE_MADE}`))).toBe(false); // try 앞
  expect(madeAfterAdd(cut(without, "if (e instanceof NetworkError) return { kind: 'offline' };", `${NOTE_MADE} if (e instanceof NetworkError) return { kind: 'offline' };`))).toBe(false); // catch 안
  expect(madeAfterAdd(cut(without, /(SAVE_FAIL\), cause: e \};\s*\})/, `$1 finally { ${NOTE_MADE} }`))).toBe(false); // finally 블록(성공 · 실패 모두)
  expect(madeAfterAdd(cut(without, 'void run.finally(() => {', `void run.finally(() => { ${NOTE_MADE}`))).toBe(false); // 약속의 finally 콜백
  expect(madeAfterAdd(cut(without, /(v = await margins\.add\([^;]*);/, `$1.catch((e) => { ${NOTE_MADE} throw e; });`))).toBe(false); // 약속의 .catch 콜백
  expect(madeAfterAdd(cut(without, /(v = await margins\.add\([^;]*);/, `$1.catch((e) => { console.warn(e); ${NOTE_MADE} throw e; });`))).toBe(false); // .catch 콜백 — 여러 문장(바로 앞이 ;)
  expect(madeAfterAdd(cut(without, /(v = await margins\.add\([^;]*);/, `$1.then((x) => x, (e) => { console.warn(e); ${NOTE_MADE} throw e; });`))).toBe(false); // .then(ok, fail)의 실패 콜백
  expect(madeAfterAdd(cut(note, NOTE_MADE, `if (route.bookId) ${NOTE_MADE}`))).toBe(false); // 조건 감싸기 — 한 줄
  expect(madeAfterAdd(cut(note, NOTE_MADE, `if (route.bookId) { ${NOTE_MADE} }`))).toBe(false); // 조건 감싸기 — 블록
  expect(madeAfterAdd(cut(without, /(v = await margins\.add\([^;]*;)/, `$1 ${NOTE_MADE}`))).toBe(true); // 음성 대조 — try 안 add 바로 뒤(같은 뜻)
  expect(madeAfterAdd(cut(note, NOTE_MADE, `if (route.bookId) { console.warn(route.bookId); } ${NOTE_MADE}`))).toBe(true); // 음성 대조 — 앞 문장이 블록으로 끝나도 문장 끝
});

// REQ-399 — 「여백을 남겼어요」(savedNotice.mark)는 지운 쪽지(!gone)가 아닐 때의 블록 안에서만, 파일에 한 곳. 1.4.0 T3에서 한 줄 → 블록이 되며 WIRES needle이 바뀌어 이 축을 따로 잠근다
/** 블록의 바로 안 문장들 — 안쪽 { } 는 비워 접고 ; 로 나눈다(중첩 if 블록 · 콜백 안 문장은 바로 안이 아니다) */
const topStatements = (block: string) => {
  let inner = block.slice(1, -1);
  for (let prev = ''; prev !== inner; ) [prev, inner] = [inner, inner.replace(/\{[^{}]*\}/g, '{}')];
  return inner.split(';').map((x) => x.trim());
};
test('REQ-399 · savedNotice.mark()는 「edited && !gone」 조건 블록의 바로 안 문장 한 곳뿐(!gone 빼기 · 블록 밖 · 중첩 조건 · 삼항이면 잡힌다)', () => {
  const COND = 'edited.current && !gone.current) {';
  const markInside = (t: string) =>
    count(t, 'savedNotice.mark()') === 1 && count(t, COND) === 1 && topStatements(bodyOf(t, 'edited.current && !gone.current)')).includes('savedNotice.mark()');
  const note = srcOf(NOTE);
  expect(markInside(note)).toBe(true);
  expect(markInside(cut(note, COND, 'edited.current) {'))).toBe(false); // !gone 빼기
  expect(markInside(`${cut(note, 'savedNotice.mark();', '')}\nsavedNotice.mark();`)).toBe(false); // 블록 밖으로
  expect(markInside(`${note}\nsavedNotice.mark();`)).toBe(false); // 다른 자리에 하나 더
  expect(markInside(cut(note, 'savedNotice.mark();', 'if (gone.current) savedNotice.mark();'))).toBe(false); // 중첩 조건(한 줄)
  expect(markInside(cut(note, 'savedNotice.mark();', 'if (gone.current) { savedNotice.mark(); }'))).toBe(false); // 중첩 조건(블록)
  expect(markInside(cut(note, 'savedNotice.mark();', 'gone.current ? savedNotice.mark() : null;'))).toBe(false); // 삼항
});

// T3 PR 리뷰 2회차 — 설정 스위치의 읽기(처음 그릴 때 기기 칸 → 화면) · 누름(화면 상태 = 누른 값 · 기기 칸 = 켬 '1' / 끔 '0'). 본문을 통째로 고정해 지우기 · 반전 · 조건 감싸기를 잡는다
const CREDIT_READ = /useEffect\(\(\) => \{\s*void creditOn\(AsyncStorage\)\.then\(setCredit\);\s*\}, \[\]\);/;
const CREDIT_WRITE = /async function setCreditOn\(on: boolean\) \{\s*setCredit\(on\);\s*await AsyncStorage\.setItem\(CREDIT_KEY, on \? '1' : '0'\);\s*\}/;
test("응원 REQ-12 · 설정 출처 스위치 — 처음에 기기 칸을 읽어 화면에 · 누르면 화면 = 누른 값 · 칸 = '1'/'0'(지우기 · 반전 · 조건 감싸기는 잡힌다)", () => {
  const ok = (t: string) => CREDIT_READ.test(t) && CREDIT_WRITE.test(t);
  const s = srcOf(join('app', '(tabs)', 'settings.tsx'));
  expect(ok(s)).toBe(true);
  expect(ok(cut(s, 'void creditOn(AsyncStorage).then(setCredit);', ''))).toBe(false); // 읽기 지움
  expect(ok(cut(s, 'void creditOn(AsyncStorage).then(setCredit);', 'if (tipsOn) void creditOn(AsyncStorage).then(setCredit);'))).toBe(false); // 조건 감싸기
  expect(ok(cut(s, 'void creditOn(AsyncStorage).then(setCredit);', 'void creditOn(AsyncStorage).then((v) => setCredit(!v));'))).toBe(false); // 읽은 값 반전
  expect(ok(cut(s, 'setCredit(on);', 'setCredit(!on);'))).toBe(false); // 화면 반전
  expect(ok(cut(s, 'setCredit(on);', 'if (on) setCredit(on);'))).toBe(false); // 화면 조건 감싸기
  expect(ok(cut(s, 'setCredit(on);', ''))).toBe(false); // 화면 갱신 지움
});

// 1.4.0 유입 T3 — 출처 줄은 「옮겨 담기」 글에 붙지 않는다(REQ-13). marginSave가 buildNoteExport를 쓰는 것은 양성 대조(그 파일을 실제로 읽고 있다)
test('응원 REQ-13 · 옮겨 담기(marginSave)에는 출처 줄이 없다 — withCredit 0 · buildNoteExport는 있다', () => {
  const s = srcOf(join('lib', 'marginSave.ts'));
  expect(count(s, 'buildNoteExport(')).toBeGreaterThan(0);
  expect(count(s, 'withCredit')).toBe(0);
  expect(count(cut(s, 'buildNoteExport(', 'withCredit(buildNoteExport('), 'withCredit')).not.toBe(0); // 심으면 잡힌다
});

// 1.4.0 유입 T3 — 홈은 stop() 안 결과 줄 뒤(시작에선 부르지 않는다) · 쪽지는 「남겼어요」 표시와 같은 조건 블록 안(버린 쪽지 · 안 고친 쪽지에선 부르지 않는다)
test('응원 REQ-14 · 홈 리뷰 요청은 stop()의 정지 결과 뒤 · 쪽지 리뷰 요청은 savedNotice.mark()와 같은 블록(밖으로 빼면 잡힌다)', () => {
  const ASK_HOME = 'void maybeAskReview(progress?.streak ?? 0);';
  const stopOk = (t: string) => {
    const b = bodyOf(t, 'async function stop(');
    return b.indexOf(ASK_HOME) > b.indexOf('await stopMeasure(') && b.indexOf('await stopMeasure(') >= 0;
  };
  const home = srcOf(join('app', '(tabs)', 'index.tsx'));
  expect(stopOk(home)).toBe(true);
  expect(stopOk(cut(cut(home, ASK_HOME, ''), 'if (busy || !gate()) return;', `${ASK_HOME} if (busy || !gate()) return;`))).toBe(false); // 시작 쪽으로 옮긴 견본
  const ASK_NOTE = 'void maybeAskReview(0);';
  const markOk = (t: string) => {
    const b = bodyOf(t, 'edited.current && !gone.current)');
    return count(b, 'savedNotice.mark();') === 1 && count(b, ASK_NOTE) === 1;
  };
  const note = srcOf(NOTE);
  expect(markOk(note)).toBe(true);
  expect(markOk(cut(cut(note, ASK_NOTE, ''), 'savedNotice.mark();', 'savedNotice.mark(); }\n ' + ASK_NOTE + ' {'))).toBe(false); // 블록 밖으로 뺀 견본
});
test.each(WIRES)('A1 리뷰 15 · $id — 화면이 lib 판정을 쓴다(돌연변이를 심으면 잡힌다)', ({ rel, needle, n, mutant }) => {
  const s = srcOf(rel);
  expect(count(s, needle)).toBe(n);
  const mutated = s.replace(needle, mutant); // 첫 자리 하나만 — 둘인 줄은 하나만 바뀌어도 잡혀야 한다
  expect(mutated).not.toBe(s); // 심기가 실제로 들어갔다
  expect(count(mutated, needle)).not.toBe(n);
});

// 리뷰 minor — 위 WIRES는 keepLog 한 줄만 본다. deps가 []면 열 때 한 번만 써서 질문 도착 · 다시 연결 뒤 기록이 사본에 안 남는다(REQ-754)
const KEEP_EFFECT = /useEffect\(\(\) => \{\s*if \(note !== null\) void keepLog\(AsyncStorage, userIdRef\.current, note\.id, note\.questions\);\s*\}, \[note\?\.questions\]\);/;
test('REQ-754 · 기기 사본 쓰기 효과의 deps = [note?.questions](deps를 []로 심으면 잡힌다)', () => {
  const s = srcOf(NOTE);
  expect(KEEP_EFFECT.test(s)).toBe(true);
  const planted = s.replace('}, [note?.questions]);', '}, []);');
  expect(planted).not.toBe(s); // 심기가 실제로 들어갔다
  expect(KEEP_EFFECT.test(planted)).toBe(false);
});

// 리뷰 minor — 내 차례 누르기(REQ-752)는 이어 쓰기만: focusEnd 본문은 고른 질문(focus)도 칸도 건드리지 않는다
const FOCUS_END_WRITES = /setFocus\(|focusRef\.current\s*(?:\+=|=(?!=))|sync\.current/;
test('REQ-752 · focusEnd 본문에 setFocus · focusRef · sync.current 쓰기가 없다(setFocus(null)을 심으면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const body = bodyOf(s, 'function focusEnd(');
  expect(body).toContain('composer.current?.focus()');
  expect(FOCUS_END_WRITES.test(body)).toBe(false);
  const planted = (line: string) => bodyOf(s.replace('function focusEnd() {', `function focusEnd() {\n    ${line}`), 'function focusEnd(');
  for (const line of ['setFocus(null);', 'focusRef.current = null;', 'void sync.current?.edit(id, { focus: null });'])
    expect([line, FOCUS_END_WRITES.test(planted(line))]).toEqual([line, true]);
  expect(planted('x();')).toContain('x();'); // 심기가 실제로 들어갔다
});

// 1.4.0 응원 PR 리뷰 — 두 번 누름 잠금은 「검사 → 걸기 → 사기 → 풀기」 순서여야 한다(풀기가 사기 앞이면 구매 중 두 번째 누름이 다시 산다). 한 줄 WIRES는 순서를 못 본다
test('응원 두 번 누름 · buy()는 검사 → 걸기 → buyTip → 풀기 순서(풀기를 앞당기면 잡힌다)', () => {
  const STEPS = ['if (lock.current) return;', 'lock.current = true;', 'await buyTip(tipStore, id)', 'lock.current = false;'];
  const ordered = (t: string) => {
    const b = bodyOf(t, 'async function buy(');
    const at = STEPS.map((x) => b.indexOf(x));
    return at.every((x, i) => x >= 0 && (i === 0 || x > at[i - 1]));
  };
  const s = srcOf(join('app', 'tip.tsx'));
  expect(ordered(s)).toBe(true);
  expect(ordered(cut(cut(s, 'lock.current = false;', ''), 'lock.current = true;', 'lock.current = true; lock.current = false;'))).toBe(false);
});

// 1.4.0 응원 PR 리뷰 — 공유 Row의 잠금(누름 막기)과 읽기 라벨의 값 몫. Button도 `disabled={off}`를 써서 파일 전체 WIRES로는 Row 것을 가리지 못한다 — Row 본문만 본다
test('응원 · 공유 Row는 disabled · busy면 누름을 막고 읽기 라벨에 값을 넣는다(빼면 잡힌다)', () => {
  const rowOf = (t: string) => t.slice(t.indexOf('export function Row('), t.indexOf('export function RowGroup('));
  const NEEDLES = ['const off = p.disabled || p.busy;', 'disabled={off}', "accessibilityLabel={[p.title, p.meta, p.value].filter(Boolean).join(', ')}"];
  const locks = (r: string) => NEEDLES.every((x) => count(r, x) === 1);
  const r = rowOf(srcOf(join('components', 'ui.tsx')));
  expect(locks(r)).toBe(true);
  expect(locks(cut(r, 'const off = p.disabled || p.busy;', 'const off = p.busy;'))).toBe(false);
  expect(locks(cut(r, 'disabled={off}', 'disabled={false}'))).toBe(false);
  expect(locks(cut(r, '[p.title, p.meta, p.value]', '[p.title, p.meta]'))).toBe(false);
});

// 여백 오프라인 열기(설계 2026-11-10 §5.1 · §5.2 · §5.3 · §5.4) — 갈래 본문 · 순서는 한 줄 WIRES로 못 본다
const newBookOpens = (s: string) => {
  const branch = bodyOf(s, 'else if (route.bookId !== null)');
  const head = branch.indexOf("setHead({ ...cachedHead({ bookId: route.bookId, book, quote: '' })");
  return (
    head >= 0 && branch.indexOf('library.materials(route.bookId)') > head && // 머리를 재료 요청보다 먼저 — .then 안으로 옮기면 오프라인에서 「불러오는 중」에 멈춘다
    !/await library\.materials\(/.test(branch) &&
    // 404면 머리를 걷어야 오류 화면이 그려진다(오류는 !head 안에서만) — 줄 끝 주석은 srcOf가 이미 걷었고 \r은 \s*가 먹는다(같은 줄에 다른 코드를 붙이면 잡힌다)
    /if \(e instanceof ApiError && e\.status === 404\) \{\s*setHead\(null\);\s*setLoadError\(\{ message: e\.message, notFound: true \}\);/.test(branch)
  );
};
test('REQ-391 · 새 책 쪽지는 재료를 기다리지 않고 캐시 머리를 먼저 그린다 · 재료 404면 머리를 걷고 「돌아가기」 오류(await · .then 안으로 옮기기 · 404 조건을 바꾸면 잡힌다)', () => {
  const s = srcOf(NOTE);
  expect(newBookOpens(s)).toBe(true);
  expect(newBookOpens(cut(s, 'else if (route.bookId !== null) {', 'else if (route.bookId !== null) {\n const m = await library.materials(route.bookId);'))).toBe(false);
  expect(newBookOpens(cut(s, 'setLoadError({ message: e.message, notFound: true })', 'undefined'))).toBe(false);
  expect(newBookOpens(cut(s, "cachedHead({ bookId: route.bookId, book, quote: '' })", "{ bookTitle: null, bookLine: null, field: true }"))).toBe(false);
  const HEAD = "setHead({ ...cachedHead({ bookId: route.bookId, book, quote: '' }), quoteSource: null });";
  expect(newBookOpens(cut(cut(s, HEAD, ''), 'void library.materials(route.bookId).then(takeMaterials, (e) => {', `void library.materials(route.bookId).then((m) => { ${HEAD} takeMaterials(m); }, (e) => {`))).toBe(false); // 머리를 재료 성공 안으로
  expect(newBookOpens(cut(s, /(e\.status === 404\) \{\s*)setHead\(null\);/, '$1'))).toBe(false); // 머리를 안 걷으면 오류 화면이 안 그려진다
  expect(newBookOpens(cut(s, /e\.status === 404\) \{(\s*setHead\(null\))/, 'e.status === 999) {$1'))).toBe(false);
  expect(newBookOpens(cut(s, /if \(e instanceof ApiError && e\.status === 404\) \{(\s*setHead\(null\))/, 'if (true) {$1'))).toBe(false); // 연결 실패에도 머리를 걷는다(오프라인 열기가 깨진다)
  expect(newBookOpens(cut(s, 'setHead(null);', 'setHead(null); return;'))).toBe(false); // C1 — 같은 줄에 붙인 코드(2차 리뷰 F6-5)
});

const OPEN_FROM_DEVICE = [
  'const v = await readNote(() => margins.get(id), () => s.drop(id));', // 문장 전체 · 세미콜론까지 — .catch 꼬리로 lib 정책(readNote)을 우회하면 잡힌다
  'v ? await s.open(toDoc(v)) : await s.local(id)',
  'if (slot === null) throw new NetworkError();',
  'if (v && slot.dirty) void save();',
];
test('REQ-392 · 기존 쪽지 읽기가 연결 실패면 기기 칸으로 · 칸이 없으면 지금 오류 · 오프라인으로 열면 열 때 보내지 않는다(빼면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const branch = (x: string) => bodyOf(x, 'if (route.noteId !== null)');
  for (const needle of OPEN_FROM_DEVICE) {
    expect([needle, count(branch(s), needle)]).toEqual([needle, 1]);
    expect([needle, count(branch(cut(s, needle, '')), needle)]).toEqual([needle, 0]);
  }
});

test('REQ-392 · 395 · 서버 판 없이 열 때만 기기 칸 표시를 세우고 알림을 띄운다(빼거나 조건을 뒤집으면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const FLAG = /if \(!v\) \{\s*fromDevice\.current = true;\s*setNotice\(\{ message: OFFLINE_OPEN \}\);/;
  const branch = (x: string) => bodyOf(x, 'if (route.noteId !== null)');
  expect(FLAG.test(branch(s))).toBe(true);
  expect(FLAG.test(branch(cut(s, 'fromDevice.current = true;', '')))).toBe(false);
  expect(FLAG.test(branch(cut(s, /if \(!v\) \{(\s*)fromDevice/, 'if (v) {$1fromDevice')))).toBe(false);
});

test('REQ-393 · 기기 칸으로 연 쪽지가 처음 서버에 닿으면 put 어댑터가 서버 판을 받는다 · 그 뒤 PUT은 판 · 옮긴 문장만 바꾼다(빼거나 다 받게 하면 잡힌다)', () => {
  const firstServer = (s: string) => {
    const put = bodyOf(s, 'put: async');
    return count(put, 'if (serverRef.current === null) {') === 1 && /if \(serverRef\.current === null\) \{\s*takeServer\(v\);/.test(put) &&
      count(put, 'takeServer(') === 1 && !put.includes('setNote(') && !put.includes('roundsRef.current ='); // 그 뒤 PUT은 질문 기록을 다시 세우지 않는다(설계 §5.3)
  };
  const s = srcOf(NOTE);
  expect(firstServer(s)).toBe(true);
  expect(firstServer(cut(s, 'if (serverRef.current === null) {', 'if (false) {'))).toBe(false);
  const ELSE = /\} else \{\s*serverRef\.current = v;\s*loadedQuote\.current = v\.quote;\s*\}/;
  expect(firstServer(cut(s, ELSE, '} else {\n takeServer(v);\n }'))).toBe(false);
  expect(firstServer(cut(s, ELSE, '} else {\n serverRef.current = v;\n loadedQuote.current = v.quote;\n setNote(v);\n }'))).toBe(false);
});

test('REQ-397 · 실패 띠 걷기는 onOutcome의 saved 갈래 안에 있다(갈래 밖으로 옮기면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const W = 'setNotice((n) => (n?.message === OFFLINE_SAVE ? null : n))';
  const inSaved = (x: string) => count(bodyOf(x, "if (r.kind === 'saved')"), W) === 1; // 파일 전체 1회는 WIRES 「REQ-397 실패 띠 걷기」가 본다 — 둘이 함께면 나머지 자리는 0
  const ERR = "else if (r.kind === 'error') setNotice({ message: r.message, tone: 'error' });";
  const OFF = 'setNotice({ message: OFFLINE_SAVE });';
  expect(inSaved(s)).toBe(true);
  expect(inSaved(cut(cut(s, W + ';', ''), ERR, ERR + '\n' + W + ';'))).toBe(false); // onOutcome 끝으로
  expect(inSaved(cut(cut(s, W + ';', ''), OFF, OFF + '\n' + W + ';'))).toBe(false); // offline 갈래로
});

// 여백 오프라인 열기 리뷰 반영(addendum 2026-11-10 §7 T4) — 순서 · 자리 · 묶음은 한 줄 WIRES로 못 본다.
// 옛 「둘 다 남기기는 새 쪽지를 먼저 만들고…」 문자열 순서 가드는 지웠다 — 순서는 lib keepConflict로 옮겨 marginSave.test가 호출 순서를 행동으로 본다.
test('REQ-398 · 다른 기기가 고친 뒤의 빈 칸은 그리기 전에 서버 글로 바꾼다(빼거나 그린 뒤로 옮기면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const L = 'if (v && staleEmpty(slot, v.revision, v.questions.rounds.length)) slot = await s.takeTheirs(id, toDoc(v));';
  const before = (x: string) => {
    const b = bodyOf(x, 'if (route.noteId !== null)');
    const at = b.indexOf(L);
    return count(b, L) === 1 && at > b.indexOf('if (slot === null) throw new NetworkError();') && at < b.indexOf('applyDoc('); // 여백 채팅 PR-3 — applyText → applyDoc
  };
  expect(before(s)).toBe(true);
  expect(before(cut(s, L, ''))).toBe(false);
  expect(before(cut(cut(s, L, ''), 'sync.current = s;', `${L}\n sync.current = s;`))).toBe(false); // 그린 뒤 — 편집기는 빈 채로 남아 떠날 때 지운다
});

test('REQ-394 · 충돌 처리 효과 묶음 — 칸 읽기 · 새 쪽지 만들기 · 덮기를 그대로 넘긴다(만들지 않는 add · 빈 칸 읽기를 심으면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const DEPS = 'keepConflict(which, v, { mine: () => s.local(id), add: margins.add, keepMine: () => s.keepMine(id, toDoc(v)) })';
  const inResolve = (x: string) => count(bodyOf(x, 'async function resolveConflict('), DEPS);
  expect(inResolve(s)).toBe(1);
  for (const [from, to] of [
    ['add: margins.add', 'add: async () => undefined'],
    ['mine: () => s.local(id)', 'mine: async () => null'],
  ]) {
    const m = s.replace(from, to);
    expect([from, m !== s, inResolve(m)]).toEqual([from, true, 0]);
  }
});

test('REQ-394 · 충돌 처리가 끝나기 전엔 창을 다시 열지 않는다 · 끝나면 어느 길로든 되돌린다 — 처리 중 옛 판 자동저장의 409로 창이 겹치지 않고, 만들기 · GET이 실패한 뒤에도 409를 삼키지 않는다(옛 자리로 되돌리거나 · 한 자리라도 빼거나 · 다른 길로 옮기면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const R = 'conflictOpen.current = false';
  const late = (x: string) => {
    const b = bodyOf(x, 'async function resolveConflict(');
    const keep = b.indexOf('await keepConflict(');
    const reset = b.indexOf(R, keep);
    const pre = b.slice(0, keep);
    const then = bodyOf(b, "if (which !== 'theirs')");
    const after = b.indexOf(then) + then.length;
    return (
      !/^\{\s*conflictOpen\.current = false;/.test(b) &&
      keep > b.indexOf('await margins.get(') &&
      reset > keep &&
      reset < b.indexOf('if (!res.ok)') && // 만들기 실패 갈래도 되돌린다
      reset < b.indexOf('onOutcome(res.r)') && // 덮기가 받은 진짜 409(onOutcome)보다 먼저
      count(b, R) === 4 && // 일찍 끝남 · 효과 뒤 · 그쪽 불러오기 뒤 · catch — 하나라도 빠지면 그 길 뒤 그 방문 내내 창이 안 뜬다
      count(pre, R) === 1 && /if \(!s \|\| id === null\) \{\s*conflictOpen\.current = false;\s*return;/.test(pre) && // ① 효과 앞에는 일찍 끝남 하나뿐 — 처리 중엔 창을 다시 열지 않는다
      /\} catch \(e\) \{\s*conflictOpen\.current = false;/.test(b) && // ② catch 첫 문장 — GET이 실패해도 되돌린다
      then !== '' && count(b.slice(after, b.indexOf('} catch (e) {')), R) === 1 // ③ 그쪽 불러오기 길에 하나(takeTheirs 앞뒤는 허용 — R21)
    );
  };
  expect(late(s)).toBe(true);
  expect(late(cut(s, /(async function resolveConflict\([^)]*\) \{)/, '$1\n    conflictOpen.current = false;'))).toBe(false); // 리뷰 때 꼴(함수 첫 줄)
  const noReset = cut(s, /(const res = await keepConflict\([^\n]*\n)\s*conflictOpen\.current = false;/, '$1');
  expect(late(cut(noReset, 'onOutcome(res.r);', 'conflictOpen.current = false;\n onOutcome(res.r);'))).toBe(false); // else 안으로 — 만들기 실패 갈래에서 빠진다
  expect(late(cut(s, /(\} catch \(e\) \{)\s*conflictOpen\.current = false;/, '$1'))).toBe(false); // catch 되돌리기 지움 — GET 실패 뒤
  // 2차 리뷰 F6-1 — 자리별(옮기기)
  // 그쪽 불러오기 되돌리기를 takeTheirs 앞뒤 어느 쪽에 두든 걷는다 — 허용 이동(R21)을 소스에 심어도 아래 cut이 깨지지 않는다
  const THEIRS = /(?:conflictOpen\.current = false;\s*)?(const slot = await s\.takeTheirs\(id, toDoc\(v\)\);)(?:\s*conflictOpen\.current = false;)?/;
  const GET = /(const v = await margins\.get\(id\);\s*takeServer\(v\);)/;
  expect(late(cut(cut(s, THEIRS, '$1'), GET, '$1\n conflictOpen.current = false;'))).toBe(false); // A1 — 그쪽 쪽을 GET 뒤로: 이 기기 것 유지 · 둘 다 남기기 처리 중 창이 풀린다
  expect(late(cut(cut(s, /(\} catch \(e\) \{)\s*conflictOpen\.current = false;/, '$1'), GET, '$1\n conflictOpen.current = false;'))).toBe(false); // A2 — catch 것을 GET 뒤로: GET이 실패하면 그 방문 내내 409를 삼킨다
  expect(late(cut(cut(s, THEIRS, '$1'), 'const res = await keepConflict(', 'conflictOpen.current = false;\n const res = await keepConflict('))).toBe(false); // R22
  expect(late(cut(cut(s, THEIRS, '$1'), 'const slot = await s.takeTheirs(id, toDoc(v));', 'conflictOpen.current = false;\n const slot = await s.takeTheirs(id, toDoc(v));'))).toBe(true); // R21 허용 — 넓어지는 틈은 칸 쓰기 ms · 그 창의 단추는 그쪽 판과 같은 칸만 보낸다
});

test('REQ-394 · 둘 다 남긴 뒤 알림은 덮기 결과 알림 뒤에 — 덮기가 mismatch여도 「새 쪽지로 남겼어요」가 남는다(앞으로 옮기면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const BOTH = 'if (res.both) setNotice({ message: BOTH_KEPT })';
  const after = (x: string) => {
    const t = bodyOf(bodyOf(x, 'async function resolveConflict('), "if (which !== 'theirs')");
    const o = t.indexOf('onOutcome(res.r)');
    return o >= 0 && o < t.indexOf(BOTH);
  };
  expect(after(s)).toBe(true);
  expect(after(cut(cut(s, /\s*if \(res\.both\) setNotice\(\{ message: BOTH_KEPT \}\);/, ''), 'onOutcome(res.r);', `${BOTH};\n onOutcome(res.r);`))).toBe(false);
});

test('REQ-393 · 서버 판이 처음 서는 모든 길(자동저장 첫 PUT · 충돌 GET)에서 오프라인 열기 알림을 걷는다 — takeServer 한 곳(지우거나 put 어댑터로 되돌리면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const W = 'setNotice((n) => (n?.message === OFFLINE_OPEN ? null : n));';
  const once = (x: string) =>
    count(bodyOf(x, 'function takeServer('), W) === 1 && count(x, W) === 1 &&
    /const v = await margins\.get\(id\);\s*takeServer\(v\);/.test(bodyOf(x, 'async function resolveConflict(')); // 충돌 GET도 takeServer를 지난다(2차 리뷰 F6-3)
  expect(once(s)).toBe(true);
  const gone = cut(s, W, '');
  expect(once(gone)).toBe(false);
  expect(once(cut(gone, /(if \(serverRef\.current === null\) \{\s*takeServer\(v\);)/, `$1\n${W}`))).toBe(false); // put 어댑터로 되돌림
  expect(once(cut(s, /(const v = await margins\.get\(id\);)\s*takeServer\(v\);/, '$1'))).toBe(false); // B1 — 걷기 · 질문 기록 · 409 표시 걷기가 그 길에서 빠진다
  expect(once(cut(s, /(const v = await margins\.get\(id\);\s*)takeServer\(v\);/, '$1serverRef.current = v;'))).toBe(false); // R23
});

// 여백 오프라인 열기 2차 리뷰 반영(addendum-2 §7 T3) — 409 표시를 세우는 곳 · 걷는 곳
test('REQ-401 · 402 · 409를 받고 그쪽 판을 읽기 전엔 떠날 때 지우지 않는다 — 창이 뜰 때 · 질문 보내기 · 내보낸 표시 저장이 409를 받을 때 세우고, 서버 판을 받을 때(takeServer) · 충돌 처리 읽기가 404일 때만 걷는다(빼거나 옮기면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const SET = 'unreadTheirs.current = true;';
  const CLR = 'unreadTheirs.current = false;';
  const GONE_CLR = /\} catch \(e\) \{\s*conflictOpen\.current = false;\s*if \(isGone\(e\)\) unreadTheirs\.current = false;/;
  // REQ-402 — 질문 보내기는 다시 던지기까지 본다(빼면 다시 보내기 · 동의 시트 · 오류 문구가 뭉개진다). \s*가 줄바꿈 · \r을 먹어 한 줄로 이어 써도 초록이다
  const AI409 = /margins\.ai\(id, \{ step, revision, focus: step === 'ASK' \? null : f \}\)\.catch\(\(e\) => \{\s*if \(e instanceof ApiError && e\.status === 409\) unreadTheirs\.current = true;\s*throw e;\s*\}\)/;
  const EXPORT409 = /void sync\.current\?\.flush\(id, \{ exported: true \}\)\.then\(\(o\) => \{\s*if \(o\.kind === 'conflict'\) unreadTheirs\.current = true;\s*\}\);/;
  const marked = (x: string) =>
    /if \(conflictOpen\.current\) return;\s*conflictOpen\.current = true;\s*unreadTheirs\.current = true;/.test(bodyOf(x, 'function askConflict(')) &&
    AI409.test(bodyOf(x, 'function runAi(')) && EXPORT409.test(bodyOf(x, 'async function exportNote(')) &&
    count(x, SET) === 3 && // 세우는 곳은 창이 뜰 때 · 질문 보내기 409 · 내보낸 표시 저장 409 셋뿐(이 방문에서 409를 받는 곳 전부 — 설계 §2 전수 행)
    count(bodyOf(x, 'function takeServer('), CLR) === 1 && GONE_CLR.test(bodyOf(x, 'async function resolveConflict(')) && count(x, CLR) === 2;
  expect(marked(s)).toBe(true);
  expect(marked(cut(s, /\s*unreadTheirs\.current = true;/, ''))).toBe(false); // 창이 뜰 때 세우지 않으면(첫 자리 = askConflict — 파일 순서) GET이 실패한 뒤 비우고 떠날 때 지운다
  expect(marked(cut(cut(s, /\s*unreadTheirs\.current = true;/, ''), 'if (conflictOpen.current) return;', `${SET}\n if (conflictOpen.current) return;`))).toBe(false); // 일찍 끝남 앞 — 처리 중 삼킨 409가 푼 충돌 뒤에도 표시를 되살린다
  expect(marked(cut(s, /(OFFLINE_OPEN \? null : n\)\);)\s*unreadTheirs\.current = false;/, '$1'))).toBe(false); // 서버 판을 받아도 안 걷으면 푼 충돌 뒤 빈 쪽지를 안 지운다
  expect(marked(cut(s, 'if (isGone(e)) unreadTheirs.current = false;', CLR))).toBe(false); // 404가 아닌 실패에도 걷으면 GET 실패 뒤 지운다
  expect(marked(cut(s, 'if (e instanceof ApiError && e.status === 409) unreadTheirs.current = true;', ''))).toBe(false); // 질문 보내기 409에 세우지 않으면 질문이 안 나간 뒤 비우고 떠날 때 지운다(REQ-402)
  expect(marked(cut(s, "if (o.kind === 'conflict') unreadTheirs.current = true;", ''))).toBe(false); // 내보낸 표시 저장 409에 세우지 않으면 공유한 뒤 비우고 떠날 때 지운다(REQ-402)
});

test('REQ-399 · 다른 곳에서 지운 쪽지는 그 뒤 저장 결과가 「찾을 수 없어요」를 덮지 않는다(빼면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const STICKY = /function onOutcome\(r: SaveOutcome\) \{\s*if \(gone\.current \|\| r\.kind === 'gone'\) \{\s*gone\.current = true;\s*setNotice\(GONE\);\s*return;\s*\}/;
  expect(STICKY.test(s)).toBe(true);
  expect(STICKY.test(cut(s, "if (gone.current || r.kind === 'gone') {", "if (r.kind === 'gone') {"))).toBe(false);
  expect(STICKY.test(cut(s, 'gone.current = true;', ''))).toBe(false);
});

test('REQ-399 · 질문 실패가 「찾을 수 없어요」를 덮지 않는다 — 막는 줄은 runAi에서 기다림을 푼 뒤 · 결과 갈래 앞(빼거나 보내기 앞으로 옮기면 잡힌다)', () => {
  const s = srcOf(NOTE);
  const STOP = 'if (gone.current) return;';
  const guarded = (x: string) => {
    const b = bodyOf(x, 'function runAi(');
    const at = b.indexOf(STOP);
    return count(b, STOP) === 1 && at > b.indexOf('setWaiting(null)') && at < b.indexOf("if (r.kind === 'done')"); // 수는 runAi 안에서만(2차 리뷰 F6-6)
  };
  expect(guarded(s)).toBe(true);
  expect(guarded(cut(s, /(\} catch \(e\) \{\s*setSheet\(null\);)/, '$1\n if (gone.current) return;'))).toBe(true); // 동의 저장 실패에 같은 줄 — 설계 §5.I가 내다본 개선은 막지 않는다
  expect(guarded(cut(s, STOP, 'if (false) return;'))).toBe(false);
  expect(guarded(cut(cut(s, STOP, ''), 'const r = await sendAiStep(', `${STOP}\n const r = await sendAiStep(`))).toBe(false); // 보내기 앞 — 보내기 중 첫 404의 오류 문구가 덮고, 이미 지운 쪽지면 기다림이 안 풀린다
});

// T2 재확인 남은 지적 — 위 WIRES는 한 줄만 본다. 로그아웃 확인 앞 어느 줄에서도 보내기 · 읽기를 기다리지 않고(REQ-364 — 지하에서 무반응 10초),
// 알림은 포커스 확인을 지난 뒤에만 가져간다(REQ-366 — take()를 그 위로 옮기면 숨은 탭이 가져간다).
const LOGOUT_WAITS = /flushMeasures|loadDashboard|\.finish\(/;
const FOCUSED_TAKE = /if \(!focused\) return;\s*const m = measureNotice\.take\(\);/;
test('T2 재확인 · 로그아웃 확인 전엔 보내기를 기다리지 않고, 알림은 포커스된 탭만 가져간다(옮기거나 끼우면 잡힌다)', () => {
  const settings = srcOf(join('app', '(tabs)', 'settings.tsx'));
  const beforeConfirm = (s: string) => bodyOf(s, 'async function onLogout()').split('confirm:')[0];
  expect(beforeConfirm(settings)).toContain('pending:'); // 빈 조각이면 늘 초록
  expect(LOGOUT_WAITS.test(beforeConfirm(settings))).toBe(false);
  const planted = settings.replace('const [userId, a] = await Promise.all(', 'await flushMeasures(); const [userId, a] = await Promise.all(');
  expect(planted).not.toBe(settings);
  expect(LOGOUT_WAITS.test(beforeConfirm(planted))).toBe(true);

  const hook = srcOf(join('lib', 'useMeasureDashboard.ts'));
  expect(count(hook, 'measureNotice.take()')).toBe(1);
  expect(FOCUSED_TAKE.test(hook)).toBe(true);
  const moved = hook.replace(/if \(!focused\) return;(\s*)const m = measureNotice\.take\(\);/, 'const m = measureNotice.take();$1if (!focused) return;'); // 소스가 CRLF라 줄바꿈은 정규식으로
  expect(moved).not.toBe(hook);
  expect(FOCUSED_TAKE.test(moved)).toBe(false);
});

// 앱 UI 개편 — PR마다 자기 닻 바로 아래에만 넣는다(계획 7.4 — 두 PR의 넣기가 다른 자리라 rebase가 저절로 합친다). U9가 빈 닻을 지운다.
// ── UI 개편 U2b ──
// 유리는 시스템 층에만(언어 1.1-5 · REQ-476) — 콘텐츠가 유리 · 흐림 라이브러리 · @expo/ui 유리 수식어를 쓰지 않고, 시트 바탕을 칠하지 않는다(계획 「presentationBackground 없음」)
const GLASS = /from\s+['"]expo-(?:glass-effect|blur)['"]|require\(\s*['"]expo-(?:glass-effect|blur)['"]|\bglassEffect\(|\bGlassEffectContainer\b|\bpresentationBackground\(/;
// 신호 주황은 그래픽에만(REQ-451 · 언어 1.2.1 「글자에 — 안 된다」) — 글자 색으로 쓰지 않는다(palette[scheme].signal · 삼항 갈래까지)
const SIGNAL_TEXT = /\bcolor:\s*[^,}\n]*\bsignal\b|\bcolor=\{[^}]*\bsignal\b/;
// 움직임은 transform · opacity만(REQ-434) — useAnimatedStyle 밖의 두 길: 레이아웃 전환(layout=) · CSS 전환 속성(transform · opacity 하나가 아니면)
// shortcut: 배열 꼴(['opacity', 'transform'])도 잡는다 — 허용 꼴로 쓸 일이 생기면 그때 배열을 읽게 넓힌다
const LAYOUT_ANIM = /\blayout=\{|\btransitionProperty:(?!\s*['"](?:transform|opacity)['"])/;
const U2B_ROWS: Row[] = [
  { id: 'REQ-476', pattern: GLASS, skip: [], planted: "import { BlurView } from 'expo-blur';", strip: true },
  { id: 'REQ-476 require', pattern: GLASS, skip: [], planted: "const { BlurView } = require('expo-blur');", strip: true },
  { id: 'REQ-476 glassEffect', pattern: GLASS, skip: [], planted: "<Host modifiers={[glassEffect({ glass: { variant: 'regular' } })]} />", strip: true },
  { id: 'REQ-476 GlassEffectContainer', pattern: GLASS, skip: [], planted: '<GlassEffectContainer spacing={8}><Label /></GlassEffectContainer>', strip: true },
  { id: 'REQ-476 presentationBackground', pattern: GLASS, skip: [], planted: 'modifiers={[presentationBackground(color.bg)]}', strip: true },
  { id: 'REQ-451', pattern: SIGNAL_TEXT, skip: [], planted: '<Txt v="aux" style={{ color: color.signal }}>목표</Txt>', strip: true },
  { id: 'REQ-451 palette', pattern: SIGNAL_TEXT, skip: [], planted: '<Txt v="aux" style={{ color: palette[scheme].signal }}>목표</Txt>', strip: true },
  { id: 'REQ-451 삼항', pattern: SIGNAL_TEXT, skip: [], planted: '<Txt v="aux" style={{ color: on ? color.signal : color.ink }}>목표</Txt>', strip: true },
  { id: 'REQ-434 layout', pattern: LAYOUT_ANIM, skip: [], planted: '<Animated.View layout={LinearTransition}>', strip: true },
  { id: 'REQ-434 transitionProperty', pattern: LAYOUT_ANIM, skip: [], planted: "style={{ transitionProperty: 'width', transitionDuration: 200 }}", strip: true },
];
test.each(U2B_ROWS)('$id · 앱 소스에 0 · 심은 견본은 같은 스캐너에서 잡힌다', (row) => {
  expect(hits(row)).toEqual([]);
  expect(hits(row, [{ rel: join('app', 'planted.tsx'), text: row.planted }])).toHaveLength(1);
});
test('REQ-451 · REQ-434 넓힌 패턴이 허용 꼴은 잡지 않는다(그래픽 색 · opacity 전환)', () => {
  const ok = ["<Svg><Path fill={color.signal} /></Svg>", "style={{ backgroundColor: color.signal, tintColor: palette[scheme].signal }}", "style={{ transitionProperty: 'opacity' }}"];
  for (const text of ok) expect([SIGNAL_TEXT, LAYOUT_ANIM].some((p) => p.test(text))).toBe(false);
});

/** useAnimatedStyle(() => ({ … }))가 돌려주는 맨 바깥 키 — 다른 꼴로 쓰면 키를 못 읽으니 그 꼴만 허용한다(수가 어긋나면 빨갛다) */
const ANIMATED = /useAnimatedStyle\(\(\)\s*=>\s*\(\{/g;
function animatedKeys(all: { rel: string; text: string }[]) {
  const keys: string[] = [];
  let calls = 0;
  let parsed = 0;
  for (const f of all.filter((x) => !x.rel.startsWith(SELF))) {
    const s = stripComments(f.text);
    calls += count(s, 'useAnimatedStyle(');
    for (const m of s.matchAll(ANIMATED)) {
      parsed++;
      let depth = 0;
      let seg = '';
      for (let i = m.index! + m[0].length; i < s.length; i++) {
        const ch = s[i];
        if ('{[('.includes(ch)) depth++;
        if ('}])'.includes(ch)) {
          if (depth === 0) break;
          depth--;
        }
        if (ch === ',' && depth === 0) {
          keys.push(seg);
          seg = '';
        } else seg += ch;
      }
      keys.push(seg);
    }
  }
  // 식별자 키로 시작하지 않는 조각(펼침 `...` 등)은 버리지 않고 그대로 남긴다 — 허용 집합 밖이라 빨갛다
  return { calls, parsed, keys: keys.map((k) => /^\s*(\w+)/.exec(k)?.[1] ?? k.trim()).filter((k) => !!k) };
}
test('REQ-434 · useAnimatedStyle이 돌려주는 키는 transform · opacity뿐(심은 width · backgroundColor 견본은 잡힌다)', () => {
  const real = animatedKeys(ALL);
  expect(real.parsed).toBeGreaterThanOrEqual(1); // 부품(키 눌림)이 실제로 쓴다 — 빈 집합 초록 방지
  expect(real.parsed).toBe(real.calls);
  expect(new Set(real.keys)).toEqual(new Set(['transform', 'opacity']));
  const planted = animatedKeys([{ rel: join('app', 'planted.tsx'), text: 'const s = useAnimatedStyle(() => ({ width: w.value, transform: [{ scale: k.value }], backgroundColor: color.ink }));' }]);
  expect(planted.keys).toEqual(['width', 'transform', 'backgroundColor']);
  const spread = animatedKeys([{ rel: join('app', 'planted.tsx'), text: 'const s = useAnimatedStyle(() => ({ ...{ width: veil.value }, opacity: veil.value }));' }]);
  expect(spread.keys.filter((k) => k !== 'transform' && k !== 'opacity')).toHaveLength(1); // 펼침 꼴은 버리지 않고 남겨 집합 비교에서 빨갛게
  expect(animatedKeys([{ rel: join('app', 'planted.tsx'), text: 'const s = useAnimatedStyle(() => { return { width: 1 }; });' }])).toMatchObject({ calls: 1, parsed: 0 });
});

// 측정 Rigid는 성공한 뒤에만(계획 D16 · REQ-475) — 시간 문 · busy에 막힌 누름은 그 줄에 오지 못하고, 막힌 시작(blocked)은 r.error라 울리지 않는다
const RIGID = "haptic('rigid');";
const rigidAfter = (body: string, wait: string, cond: string) =>
  count(body, RIGID) === 1 && body.includes(`${cond} ${RIGID}`) && body.indexOf(wait) >= 0 && body.indexOf(RIGID) > body.indexOf(wait);
test('REQ-475 · 측정 Rigid는 성공한 뒤에만 — 홈 · 공부 start · stop은 await 결과 줄 뒤 !r.error 조건 안 · 책 화면 startReading은 r.started 조건 안(앞에 둔 견본 · 조건 없는 견본은 잡힌다)', () => {
  const sites: [string, string, string, string][] = [
    [join('app', '(tabs)', 'index.tsx'), 'async function start(', 'await startMeasure(', 'if (!r.error)'],
    [join('app', '(tabs)', 'index.tsx'), 'async function stop(', 'await stopMeasure(', 'if (!r.error)'],
    [join('components', 'Study.tsx'), 'async function start(', 'await startMeasure(', 'if (!r.error)'],
    [join('components', 'Study.tsx'), 'async function stop(', 'await stopMeasure(', 'if (!r.error)'],
    [BOOK, 'async function startReading(', 'await startFromBook(', 'if (r.started)'],
  ];
  for (const [rel, head, wait, cond] of sites) {
    const body = bodyOf(srcOf(rel), head);
    expect(rigidAfter(body, wait, cond)).toBe(true);
    const line = `${cond} ${RIGID}`;
    expect(rigidAfter(cut(body, line, RIGID), wait, cond)).toBe(false); // 조건 없음
    expect(rigidAfter(cut(cut(body, line, ''), `const r = ${wait}`, `${line}\n const r = ${wait}`), wait, cond)).toBe(false); // await 앞
  }
  const home = bodyOf(srcOf(join('app', '(tabs)', 'index.tsx')), 'async function start(');
  expect(rigidAfter(cut(cut(home, 'if (!r.error) haptic(\'rigid\');', ''), 'if (busy || !gate()) return;', `if (!r.error) ${RIGID}\n if (busy || !gate()) return;`), 'await startMeasure(', 'if (!r.error)')).toBe(false); // 시간 문 앞
});

// D1 기기 확인(2026-11-23) — 한 줄 칸의 시스템 자리표시가 칸 가운데보다 약 6.5pt 아래에 그려졌다(줄 높이는 처음부터 0이었다 · 원인은 Plex 수치 hhea 1085/−415 · typo 780/−220/500 쪽으로 추정).
// 시스템 자리표시는 숨기고(VoiceOver · 크기 계산 몫으로 글은 남긴다) 같은 face의 Txt가 그린다 · TextInput 줄 높이 0 · 입력 글자도 굵은 텍스트 face(REQ-433)
const fieldOk = (body: string) => {
  const at = body.indexOf('<TextInput');
  const input = body.slice(at, body.indexOf('/>', at));
  return (
    at >= 0 &&
    !/lineHeight/.test(input) &&
    input.includes('placeholderTextColor="transparent"') &&
    /<Txt v="body"[^>]*>\s*\{placeholder\}/.test(body) &&
    body.includes('useBold()') &&
    input.includes("plexStyle('body', { bold }).fontFamily") &&
    // 비었을 때만 그린다(제어 = value · 비제어 = 입력 이벤트) — 깨지면 쓴 글자 밑에 자리표시가 겹친다
    body.includes('{placeholder && empty ?') &&
    body.includes('setTyped(t.length > 0)') &&
    /const empty = rest\.value !== undefined \? !rest\.value : !typed;/.test(body) &&
    // 글은 남긴다(VoiceOver · 칸 크기) · 투명은 {...rest} 뒤 — 호출자가 색을 넘겨도 시스템 자리표시가 살아나지 않는다
    input.includes('placeholder={placeholder}') &&
    input.indexOf('{...rest}') >= 0 &&
    input.indexOf('placeholderTextColor="transparent"') > input.indexOf('{...rest}')
  );
};
test('D1 · Field 한 줄 칸 — 자리표시는 Txt가 그리고 시스템 자리표시는 숨긴다 · TextInput 줄 높이 0 · 입력 글자는 굵은 텍스트 face(옛 꼴 · lineHeight를 심으면 잡힌다)', () => {
  const body = bodyOf(srcOf(join('components', 'ui.tsx')), 'export function Field(');
  expect(fieldOk(body)).toBe(true);
  const old = body.replace('placeholderTextColor="transparent"', 'placeholderTextColor={color.text2}');
  const tall = body.replace("plexStyle('body', { bold }).fontFamily, fontSize: 17", "plexStyle('body', { bold }).fontFamily, fontSize: 17, lineHeight: 22");
  const always = body.replace('{placeholder && empty ?', '{placeholder ?');
  const noTrack = body.replace('setTyped(t.length > 0);', '');
  const flipped = body.replace('!rest.value : !typed;', '!rest.value : typed;');
  const noText = body.replace('placeholder={placeholder}', '');
  const order = body.replace('placeholderTextColor="transparent"', '').replace('{...rest}', 'placeholderTextColor="transparent"\n {...rest}');
  const samples = [old, tall, always, noTrack, flipped, noText, order];
  expect(samples.every((s) => s !== body)).toBe(true);
  for (const s of samples) expect(fieldOk(s)).toBe(false);
});

// ── UI 개편 U3a-1 ──
// 표지 새 크기(S~XXL)는 세로 조판 짜임을 coverLayout 하나로만 정한다(언어 1.7.1 · REQ-456) — 넘침 물러남(첫 글자 0.4w)도 coverLayout 안 갈래다.
// 첫 글자 이니셜(initialOf)은 옛 크기(row · card · head — U9까지 다리) 갈래에만 남는다
const COVER = join('components', 'Cover.tsx');
const clothOk = (src: string) => {
  const cloth = bodyOf(src, 'function ClothCover(');
  const old = bodyOf(src, 'function OldCover(');
  return cloth.includes('coverLayout(') && count(cloth, 'initialOf(') === 0 && old.length > 0 && count(src, 'initialOf(') === count(old, 'initialOf(') &&
    /function Cover\([^]*?<ClothCover\b/.test(src) &&
    // 크기 갈래: 옛 크기(row · card · head)만 옛 그림으로
    src.includes('const isOld = (s: CoverSize | OldSize): s is OldSize => s in oldCover;') && src.includes('if (isOld(p.size)) return <OldCover');
};
test('REQ-456 · 표지 새 크기가 모두 coverLayout을 쓴다 — Cover.tsx 새 크기 갈래에서 initialOf( 0(넘침 물러남 0.4w는 coverLayout 안 한 갈래) · 심은 견본은 잡힌다', () => {
  const src = srcOf(COVER);
  expect(clothOk(src)).toBe(true);
  const cloth = bodyOf(src, 'function ClothCover(');
  expect(clothOk(src.replace(cloth, cut(cloth, 'coverLayout(', 'initialOf(')))).toBe(false); // 새 갈래가 이니셜로 물러남
  expect(clothOk(src.replace(cloth, cut(cloth, /\{/, '{ const first = initialOf(p.title);')))).toBe(false); // 이니셜을 곁들임
  expect(clothOk(cut(src, /<ClothCover\b/g, '<OldCover'))).toBe(false); // 새 크기를 옛 그림으로 보냄
  expect(clothOk(cut(src, 'if (isOld(p.size))', 'if (!isOld(p.size))'))).toBe(false); // 갈래 뒤집기
  expect(clothOk(cut(src, 's is OldSize => s in oldCover;', 's is OldSize => true;'))).toBe(false); // 늘 옛 그림
});

// ── UI 개편 U3a-2 ──
// 홈 채움 키는 하우징의 측정 키 하나다(REQ-450 · 언어 1.1-3) — 「여백에 글쓰기」 kind는 writeKeyKind가 고른다(박스가 있으면 보조 · 빈 홈이면 채움). 화면에 kind="ink" 리터럴 0
const HOME = join('app', '(tabs)', 'index.tsx');
const homeKeysOk = (s: string) => count(s, '<MeasureKey') === 1 && count(s, 'kind="ink"') === 0 && count(s, 'kind={writeKeyKind(box !== null)}') === 1;
test('REQ-450 · 홈 채움 키 — 측정 키 하나(<MeasureKey 1회) · 여백에 글쓰기 = writeKeyKind · kind="ink" 리터럴 0(심은 견본은 잡힌다)', () => {
  const s = srcOf(HOME);
  expect(homeKeysOk(s)).toBe(true);
  expect(homeKeysOk(cut(s, 'kind={writeKeyKind(box !== null)}', 'kind="ink"'))).toBe(false); // 늘 채움
  expect(homeKeysOk(cut(s, 'kind={writeKeyKind(box !== null)}', "kind={box ? 'outline' : 'ink'}"))).toBe(false); // 화면이 스스로 판정
  expect(homeKeysOk(cut(s, '<MeasureKey', '<MeasureKey measuring={false} busy={false} onPress={() => undefined} />\n<MeasureKey'))).toBe(false); // 측정 키 둘
  expect(homeKeysOk(`${s}\n<Button kind="ink" label="이어 쓰기" onPress={() => go()} />`)).toBe(false); // 채움 키 둘째
  // 그 하나가 정말 채움 키인가 — MeasureKey.tsx 쪽 kind="ink" 1회(리뷰 M-1 ②)
  const key = srcOf(join('components', 'gauge', 'MeasureKey.tsx'));
  const keyInk = (k: string) => count(k, 'kind="ink"') === 1;
  expect(keyInk(key)).toBe(true);
  expect(keyInk(cut(key, 'kind="ink"', 'kind="outline"'))).toBe(false); // 측정 키가 보조로 내려감
});

// 다이얼 가운데 · 테이프엔 판독 글이 없다(REQ-449 · 언어 1.10 ① ⑥) — 오늘 시간은 작은 글 · 이번 측정은 판독값이 진다(세 번째 시계 0)
const noReadText = (dial: string, tape: string) => !/<(?:Txt|Text)\b/.test(dial) && !tape.includes('clockLabel(') && !tape.includes('durationLabel(');
test('REQ-449 · 다이얼 가운데 글 · 테이프 판독 글 없음 — Dial.tsx에 Txt · Text 0 · Tape.tsx에 clockLabel( 0(심은 견본은 잡힌다)', () => {
  const dial = srcOf(join('components', 'gauge', 'Dial.tsx'));
  const tape = srcOf(join('components', 'gauge', 'Tape.tsx'));
  expect(noReadText(dial, tape)).toBe(true);
  expect(noReadText(`${dial}\n<Txt v="gauge">32</Txt>`, tape)).toBe(false);
  expect(noReadText(`${dial}\n<Text>/60</Text>`, tape)).toBe(false);
  expect(noReadText(dial, `${tape}\n<Txt v="tick">{clockLabel(today)}</Txt>`)).toBe(false);
  expect(noReadText(dial, `${tape}\n<Txt v="tick">{durationLabel(today)}</Txt>`)).toBe(false); // 「32분」 꼴 판독 글(리뷰 M-1 ③)
});

// ── UI 개편 U3b ──
// 액세서리는 측정 중일 때만(REQ-477 · 언어 1.10 ④) — 탭 틀이 측정 가게 판정(useMeasureAccessory → accessoryOf)이 있을 때만 단다 · 「측정 종료」 단추 0(사양 결정 6)
const accessoryOk = (layout: string, acc: string) =>
  layout.includes('const acc = useMeasureAccessory();') &&
  count(layout, '<NativeTabs.BottomAccessory>') === 1 &&
  /\{acc \? \(\s*<NativeTabs\.BottomAccessory>\s*<Accessory acc=\{acc\} \/>/.test(layout) &&
  layout.includes('minimizeBehavior="onScrollDown"') &&
  acc.includes('accessoryOf(effectiveDashboard(') &&
  // 누르면 측정 중인 쪽으로(REQ-477 — U3b 리뷰 2 Minor 2 · REQ-566: 공부는 층을 연다 — 어느 탭에서든)
  acc.includes("onPress={() => (acc.mode === 'study' ? studySwitch.set(true) : router.navigate('/'))}") &&
  acc.includes("accessibilityHint={acc.mode === 'reading' ? '홈을 열어요' : '공부를 열어요'}") &&
  !/stopMeasure|측정 종료/.test(acc);
test('REQ-477 · REQ-566 · 액세서리는 측정 중일 때만 · 탭 최소화 onScrollDown · 누르면 독서 = 홈 · 공부 = 공부 층 · 측정 종료 0(늘 다는 견본 · 종료 단추 · 늘 홈 견본은 잡힌다)', () => {
  const layout = srcOf(join('app', '(tabs)', '_layout.tsx'));
  const acc = srcOf(join('components', 'Accessory.tsx'));
  expect(accessoryOk(layout, acc)).toBe(true);
  expect(accessoryOk(cut(layout, /\{acc \? \(\s*<NativeTabs\.BottomAccessory>/, '{true ? (<NativeTabs.BottomAccessory>'), acc)).toBe(false); // 늘 단다
  expect(accessoryOk(cut(layout, 'minimizeBehavior="onScrollDown"', ''), acc)).toBe(false);
  expect(accessoryOk(layout, `${acc}\n<Button kind="text" label="측정 종료" onPress={() => void stopMeasure(deps, 'reading')} />`)).toBe(false);
  expect(accessoryOk(layout, cut(acc, 'accessoryOf(effectiveDashboard(', 'accessoryOf(('))).toBe(false); // 보이는 대시보드를 건너뜀
  expect(accessoryOk(layout, cut(acc, "(acc.mode === 'study' ? studySwitch.set(true) : router.navigate('/'))", "router.navigate('/')"))).toBe(false); // 늘 홈으로
  expect(accessoryOk(layout, cut(acc, "'공부를 열어요'", "'공부 탭을 열어요'"))).toBe(false); // 옛 힌트
});

// 하우징 안 달성 알림의 글은 lib 하나(REQ-178 — goalNoticeStep → goalBody) — 홈 · 테이프가 달성 글을 짓지 않는다
test('REQ-178 · 홈 · 테이프에 달성 글자 0 — goalBody · 「목표를 채웠어요」(심은 견본은 잡힌다)', () => {
  const own = (s: string) => !/goalBody|목표를 채웠어요/.test(s);
  for (const rel of [HOME, join('components', 'gauge', 'Tape.tsx')]) {
    const s = srcOf(rel);
    expect(own(s)).toBe(true);
    expect(own(`${s}\nsetGoalNote(goalBody(progress.streak));`)).toBe(false);
    expect(own(`${s}\nsetGoalNote('오늘 목표를 채웠어요');`)).toBe(false);
  }
});

// 계기는 하나(원칙 1.1-1 · U3b 리뷰) — 판독값 훅과 액세서리는 같은 1초 틱(useSecondTick — 시작 시각의 초 경계)만 쓴다. 따로 setInterval을 돌리면 같은 화면에서 1초 엇갈린다.
// 달성 success는 달성 글(goalNoticeStep().message)을 따른다 — 화면이 채움 전환을 따로 셈하면 목표를 낮춘 관측에서 글과 햅틱이 갈린다
const oneTick = (s: string) => s.includes('useSecondTick(') && !/setInterval\(/.test(s);
test('U3b · 판독값 훅 · 액세서리는 useSecondTick 하나 · 홈 달성 햅틱 = 달성 글(심은 setInterval · 따로 셈 견본은 잡힌다)', () => {
  for (const rel of [join('lib', 'useMeasureDashboard.ts'), join('components', 'Accessory.tsx')]) {
    const s = srcOf(rel);
    expect(oneTick(s)).toBe(true);
    expect(oneTick(`${s}\nconst id = setInterval(() => setNow(Date.now()), 1000);`)).toBe(false);
  }
  // 판독값 훅은 정의 줄에도 'useSecondTick('이 있어 위 검사로는 호출이 빠져도 통과한다 — 호출 · 경계 지연을 따로 센다(U3b 리뷰 2 Minor 1)
  const hook = srcOf(join('lib', 'useMeasureDashboard.ts'));
  const CALL = 'useSecondTick(activeAt';
  const EDGE = '}, secondTickDelay(startedAt, Date.now()));';
  const hookOk = (s: string) => count(s, CALL) === 1 && count(s, EDGE) === 1;
  expect(hookOk(hook)).toBe(true);
  expect(hookOk(cut(hook, CALL, 'void (activeAt'))).toBe(false); // 호출이 빠짐 — 판독값이 멈춘다
  expect(hookOk(cut(hook, EDGE, '}, 1000);'))).toBe(false); // 고정 1초 — 두 시계가 엇갈린다
  const home = srcOf(HOME);
  expect(count(home, 'met: step.message !== null')).toBe(1);
  expect(count(cut(home, 'met: step.message !== null', 'met: progress.filled'), 'met: step.message !== null')).toBe(0);
});

// ── D2 고침 — 판독값 글자 크기 ──
// Txt가 단계 판정(fontScales)을 실제로 넘기고, 넘긴 뒤 rest가 덮을 수는 있게 앞에 둔다 · 판독값 자리 기둥은 Txt만 쓴다(Text 직접 쓰면 판정이 빠진다)
test('D2 1-3 · Txt는 allowFontScaling을 fontScales(v)로 rest 앞에 넘기고, Readout은 Text를 직접 쓰지 않는다', () => {
  const body = bodyOf(srcOf(join('components', 'ui.tsx')), 'export function Txt(');
  expect(count(body, 'allowFontScaling={fontScales(v)}')).toBe(1);
  expect(body.indexOf('allowFontScaling={fontScales(v)}')).toBeLessThan(body.indexOf('{...rest}'));
  // Readout 안에서 글자 배율을 다시 켜는 길(Text 직접 · rest로 allowFontScaling · 배율 상한 덮기 · Animated.Text)이 0(리뷰 Minor 2)
  const readoutClean = (s: string) => !/<Text\b|<Animated\.Text\b|allowFontScaling|maxFontSizeMultiplier/.test(s);
  expect(readoutClean(srcOf(join('components', 'gauge', 'Readout.tsx')))).toBe(true);
  for (const bad of ['<Txt key={i} v={v} accessible={false} allowFontScaling>', '<Animated.Text style={roll}>0</Animated.Text>', '<Txt v={v} maxFontSizeMultiplier={2}>'])
    expect(readoutClean(bad)).toBe(false);
  // hitCheck가 hitShort를 실제로 부른다 — 옛 비교식으로 되돌리면 거짓 경고가 돌아온다(리뷰 Minor 1)
  const hitWired = (s: string) => count(s, 'if (hitShort(width, height))') === 1;
  expect(hitWired(bodyOf(srcOf(join('components', 'ui.tsx')), 'function hitCheck('))).toBe(true);
  expect(hitWired('if (width < layout.hit || height < layout.hit) console.warn')).toBe(false);
});

// 탭 바 최소화(onScrollDown) · 같은 탭 다시 누르면 맨 위로는 탭 화면의 첫 자손 사슬에서 스크롤 뷰를 찾을 때만 걸린다. 배경색만 있는 루트 View는
// Fabric이 자기는 빈 뷰로 남기고 자식을 부모로 끌어올려 첫 자식이 빈 View가 된다(ViewShadowNode formsView · 스태킹 컨텍스트 아님) — collapsable={false}가
// 자식을 안에 중첩시킨다(D2 1-6 실기기 · 서재 고치기 전 1057px 고정 → 고친 뒤 원으로 줆 · react-native-screens 이슈 3954). 네 탭이 TabScreen 하나를 쓴다.
test('D2 1-6 · TabScreen 루트 View는 collapsable={false}이고 첫 자식이 스크롤 뷰다(빠진 견본은 잡힌다 · 속성 순서는 자유)', () => {
  const rootOk = (s: string) => /return \(\s*<View\b(?=[^>]*\bcollapsable=\{false\})[^>]*>\s*<Animated\.ScrollView\b/.test(s);
  expect(rootOk(srcOf(join('components', 'TabScreen.tsx')))).toBe(true);
  expect(rootOk('return (\n    <View style={{ flex: 1 }} collapsable={false}>\n      <Animated.ScrollView')).toBe(true); // 속성 순서 바꿈은 무해
  expect(rootOk('return (\n    <View style={{ flex: 1 }}>\n      <Animated.ScrollView')).toBe(false); // 줄이 빠짐
  expect(rootOk('return (\n    <View collapsable={true} style={{ flex: 1 }}>\n      <Animated.ScrollView')).toBe(false); // true
  expect(rootOk('return (\n    <View collapsable={false} style={{ flex: 1 }}>\n      <View />\n      <Animated.ScrollView')).toBe(false); // 스크롤 뷰가 첫 자식이 아님
  expect(rootOk('return (\n    <View style={{ flex: 1 }}>\n      <View collapsable={false} />\n      <Animated.ScrollView')).toBe(false); // 안쪽 View에만
});

// 자리 기둥의 숫자 한 칸은 높이를 LINE으로 직접 갖는다 — 글자가 스스로 잰 높이(실기기 157px ≠ 52pt 156px)로 쌓이면
// -idx*LINE 굴림과 칸마다 1px씩 어긋나 끝 칸 → 첫 칸 되돌림에서 일의 자리가 10px 튄다(D2 1-5 · 10초마다)
// RN은 글자 높이를 ceil((h + 0.001) × 배율) / 배율로 잰다(TextMeasurementRounding.h) — 정수 pt 줄은 늘 1px 커진다. 책 화면 RollDigit도 같은 꼴(리뷰 Minor 1).
test('D2 1-5 · 자리 기둥 숫자 칸은 굴림 걸음과 같은 height를 직접 갖는다(lineHeight만으론 안 된다) — 판독값 · 책 화면', () => {
  const rowFixed = (s: string, mapStart: string, step: string) => {
    const at = s.indexOf(mapStart);
    if (at < 0) return false;
    return new RegExp(`[{\\s,]height: ${step}\\s*[,}]`).test(s.slice(at, s.indexOf('))}', at)));
  };
  expect(rowFixed(srcOf(join('components', 'gauge', 'Readout.tsx')), 'COLUMN[slot.top].map(', 'LINE')).toBe(true);
  expect(rowFixed(srcOf(join('app', 'book', '[id].tsx')), 'DIGITS.map(', 'line')).toBe(true);
  for (const bad of [
    'COLUMN[slot.top].map((n, i) => (<Txt key={i} v={v} accessible={false}>{String(n)}</Txt>))}',
    'COLUMN[slot.top].map((n, i) => (<Txt key={i} v={v} style={{ lineHeight: LINE }}>{String(n)}</Txt>))}',
    '<View style={{ height: LINE }}>{COLUMN[slot.top].map((n, i) => (<Txt key={i} v={v}>{String(n)}</Txt>))}',
    'COLUMN[slot.top].map((n, i) => (<Txt key={i} v={v} style={{ height: LINE + 1 }}>{String(n)}</Txt>))}',
  ])
    expect(rowFixed(bad, 'COLUMN[slot.top].map(', 'LINE')).toBe(false);
});

// ── UI 개편 U3c ──
// 대기 ↔ 측정 중 두 겹 교대는 Swap 하나(언어 1.7-2 키 · 1.7-9 판독값 · 1.7-10 작은 글 — 새 움직임 체계 0) · 사라지는 겹은 누름 · VoiceOver에서 빠진다(시작 직후 키 · 글이 두 번 읽히지 않게)
// 곡선은 판 스프링 — 줄이기면 transitionFor가 transform은 바로 · opacity는 150ms(REQ-435). 작은 글은 계산 한 번(boxGoalText · textChunks needle n 1 그대로 — 사라지는 겹은 마지막 그림을 쥔다)
// busy 투명은 Swap 바깥 — 그림 안에 구우면 [읽기 시작] 누름(setBusy → 쓰기 → notify)에서 대기 겹이 투명한 그림을 쥔 채 나간다(U3c 리뷰 I-1)
const swapOk = (ui: string, key: string, home: string, readout: string) => {
  const body = bodyOf(ui, 'export function Swap(');
  return (
    count(body, "kept.current[on ? 'run' : 'idle'] = children;") === 1 && // 지금 겹만 갱신 — 양쪽을 갱신하면 사라지는 겹이 새 라벨을 그린다
    body.includes("swapY('idle', y.value, dist)") &&
    body.includes("swapY('run', y.value, dist)") &&
    !bodyOf(ui, 'const row = ').includes('p.busy') &&
    count(ui, '<View style={{ opacity: p.busy ? 0 : 1 }}>') === 1 &&
    count(ui, '{content(color.onFill)}') === 1 &&
    count(ui, '{content(color.ink)}') === 1 &&
    count(body, "const live = (which === 'run') === on;") === 1 && // 지금 상태의 겹이 산 겹 — 뒤집으면 사라진 겹이 읽히고 눌린다
    body.includes("accessibilityElementsHidden={!live}") &&
    body.includes("importantForAccessibility={live ? 'auto' : 'no-hide-descendants'}") &&
    body.includes("pointerEvents={live ? 'auto' : 'none'}") &&
    count(body, "transitionFor('plate', { reduced, prop: 'opacity' })") === 1 &&
    count(body, "transitionFor('plate', { reduced, prop: 'transform' })") === 1 &&
    count(ui, '<Swap on={p.swap} dist={SWAP.key}>{row(fg, w)}</Swap>') === 1 && // Swap 안은 busy 없는 row뿐
    count(key, 'swap={p.measuring}') === 1 &&
    count(home, '<Swap on={measuring} dist={SWAP.caption}>') === 1 &&
    count(readout, '<Swap on={live} dist={SWAP.still}>') === 1 &&
    !readout.includes('1 - on.value') // 판독값이 따로 두 겹을 짓지 않는다
  );
};
test('U3c · 측정 키 라벨 · 작은 글 · 판독값 교대는 Swap 하나 · 사라지는 겹은 누름 · VoiceOver 0 · 판 스프링(빠진 숨김 · 다른 곡선 · 따로 짓는 견본은 잡힌다)', () => {
  const ui = srcOf(join('components', 'ui.tsx'));
  const key = srcOf(join('components', 'gauge', 'MeasureKey.tsx'));
  const home = srcOf(HOME);
  const readout = srcOf(join('components', 'gauge', 'Readout.tsx'));
  expect(swapOk(ui, key, home, readout)).toBe(true);
  expect(swapOk(cut(ui, 'accessibilityElementsHidden={!live}', 'accessibilityElementsHidden={false}'), key, home, readout)).toBe(false); // 두 번 읽힌다
  expect(swapOk(cut(ui, "pointerEvents={live ? 'auto' : 'none'}", "pointerEvents='auto'"), key, home, readout)).toBe(false); // 사라지는 겹이 누름을 먹는다
  expect(swapOk(cut(ui, "const live = (which === 'run') === on;", "const live = (which === 'run') !== on;"), key, home, readout)).toBe(false); // 산 겹이 뒤집힘
  expect(swapOk(cut(ui, "transitionFor('plate', { reduced, prop: 'transform' })", "transitionFor('tape', { reduced, prop: 'transform' })"), key, home, readout)).toBe(false);
  expect(swapOk(ui, cut(key, 'swap={p.measuring}', ''), home, readout)).toBe(false); // 키 라벨이 바로 바뀐다
  expect(swapOk(ui, key, cut(home, '<Swap on={measuring} dist={SWAP.caption}>', '<Swap on={measuring} dist={SWAP.key}>'), readout)).toBe(false); // 다른 거리
  expect(swapOk(ui, key, home, `${readout}\nconst idle = useAnimatedStyle(() => ({ opacity: 1 - on.value }));`)).toBe(false);
  expect(swapOk(cut(ui, "kept.current[on ? 'run' : 'idle'] = children;", 'kept.current.idle = children; kept.current.run = children;'), key, home, readout)).toBe(false); // 같은 글 두 장
  expect(swapOk(cut(ui, "swapY('idle', y.value, dist)", "swapY('idle', y.value, SWAP.key)"), key, home, readout)).toBe(false); // dist 무시
  expect(swapOk(cut(ui, "alignItems: 'center', gap: space[2] }}>", "alignItems: 'center', gap: space[2], opacity: p.busy ? 0 : 1 }}>"), key, home, readout)).toBe(false); // busy가 그림 안
  expect(swapOk(cut(ui, '<View style={{ opacity: p.busy ? 0 : 1 }}>', '<View>'), key, home, readout)).toBe(false); // busy 투명이 사라짐
  expect(swapOk(cut(ui, '{content(color.onFill)}', '{row(color.onFill)}'), key, home, readout)).toBe(false); // 채움 겹만 바로 바뀐다
  expect(swapOk(cut(ui, '<View style={{ opacity: p.busy ? 0 : 1 }}>{p.swap === undefined ? row(fg, w) : <Swap on={p.swap} dist={SWAP.key}>{row(fg, w)}</Swap>}</View>', '(() => { const r = <View style={{ opacity: p.busy ? 0 : 1 }}>{row(fg, w)}</View>; return p.swap === undefined ? r : <Swap on={p.swap} dist={SWAP.key}>{r}</Swap>; })()'), key, home, readout)).toBe(false); // busy가 Swap이 쥐는 그림 안(리뷰 2회차 F)
});

// ── UI 개편 U4 ──
// 공부 측정 전 · 측정 중은 같은 하우징 1행이다(REQ-463 · 언어 3.6) — 측정 키는 그 1행의 채움 키 하나이고 라벨 · 램프만 바뀐다(폭 가득 「측정 종료」 0).
// 틀 return은 둘(불러오는 중 · 화면) — 측정 중 이른 return으로 다른 틀을 그리면 키가 다른 자리에서 다시 생긴다(T-256 · 엄지가 키를 다시 찾는다).
// 키는 홈과 같은 MeasureKey(측정 전 라벨만 「공부 시작」) — 라벨 · 램프 두 겹 교대(언어 1.7-2 · U3c)가 그 한 파일에서 홈 · 공부에 함께 닿는다(Button을 직접 쓰면 공부만 빠진다 — U4 리뷰 I1).
// 하우징 · 그것을 옮기는 판에 key가 붙으면 측정이 켜지고 꺼질 때 다시 생긴다(같은 fiber가 아니다 — T-256 · U4 리뷰 M2).
const STUDY = join('components', 'Study.tsx');
const STUDY_KEY = '<MeasureKey measuring={measuring} busy={busy} label="공부 시작"';
const studyOneRow = (s: string) =>
  count(s, '<Housing') === 1 &&
  count(s, STUDY_KEY) === 1 &&
  count(s, '<MeasureKey') === 1 &&
  !s.includes('lamp=') &&
  !s.includes('label="측정 종료"') &&
  count(s, '<TabScreen') === 2 &&
  !/<(Housing|Animated\.View)\b[^>]*\bkey=/.test(s) &&
  !/\bkey=\{[^}]*\bmeasuring\b/.test(s); // 어느 감쌈이든 측정을 key로 쓰면 1행이 다시 생긴다(화살표 속성 뒤 · 바깥 View 포함)
test('REQ-463 · 공부 측정 전 · 측정 중이 같은 1행 부품을 그린다 — 하우징 1 · 측정 키 = MeasureKey 1 · 틀 return 둘 · 하우징 key 0(심은 견본은 잡힌다)', () => {
  const s = srcOf(STUDY);
  expect(studyOneRow(s)).toBe(true);
  expect(studyOneRow(`${s}\n<Button kind="ink" full label="측정 종료" busy={busy} onPress={() => void stop()} />`)).toBe(false); // 폭 가득 종료 키
  expect(studyOneRow(`${s}\nif (measuring) return (<TabScreen title="공부"><Housing>{clock}</Housing></TabScreen>);`)).toBe(false); // 측정 중 이른 return
  expect(studyOneRow(cut(s, STUDY_KEY, `<MeasureKey measuring busy={false} onPress={stop} />\n${STUDY_KEY}`))).toBe(false); // 키 둘
  expect(studyOneRow(cut(s, STUDY_KEY, `<Button kind="ink" lamp={measuring ? 'on' : 'off'} label={measuring ? '측정 종료' : '공부 시작'} busy={busy}`))).toBe(false); // Button 직접 — 교대가 공부만 빠진다(I1)
  expect(studyOneRow(cut(s, '<Housing fill', "<Housing key={measuring ? 'run' : 'idle'} fill"))).toBe(false); // 측정마다 하우징 다시 생김(M2)
  expect(studyOneRow(cut(s, '<Animated.View style', "<Animated.View key={measuring ? 'run' : 'idle'} style"))).toBe(false); // 옮기는 판 다시 생김
  expect(studyOneRow(cut(s, '<Housing fill', '<View key={String(measuring)}><Housing fill'))).toBe(false); // 바깥 감쌈에 측정 key(U4 리뷰 2회차 M6)
  expect(studyOneRow(cut(s, '<Housing fill', "<Housing onPress={() => pick(book.id)} key={measuring ? 'run' : 'idle'} fill"))).toBe(false); // 화살표 속성 뒤 key(M8)
});

// 측정 키의 라벨 · 램프는 측정을 따른다 — 측정 전 라벨만 화면이 고른다(기본 「읽기 시작」 · 공부 「공부 시작」). 조각으로 본다(U3c의 swap 속성이 사이에 들어와도 깨지지 않게)
const KEY_FILE = join('components', 'gauge', 'MeasureKey.tsx');
const keyFollows = (k: string) => k.includes(`lamp={p.measuring ? 'on' : 'off'}`) && k.includes(`label={p.measuring ? '측정 종료' : (p.label ?? '읽기 시작')}`);
test('REQ-463 · MeasureKey — 라벨 · 램프가 측정을 따르고 측정 전 라벨만 받는다(심은 견본은 잡힌다)', () => {
  const k = srcOf(KEY_FILE);
  expect(keyFollows(k)).toBe(true);
  expect(keyFollows(cut(k, `lamp={p.measuring ? 'on' : 'off'}`, 'lamp="off"'))).toBe(false); // 램프가 측정을 따르지 않는다
  expect(keyFollows(cut(k, `(p.label ?? '읽기 시작')`, `'읽기 시작'`))).toBe(false); // 공부 라벨을 못 받는다
});

// 공부 채움 키는 둘이고 동시에 보이지 않는다(REQ-450) — 하우징의 측정 키(책이 있거나 측정 중) · 빈 공부 서재의 「제목으로 찾기」(책이 없고 측정 전). 공부 서재의 담기 키는 보조
const STUDY_EMPTY_FILL = 'kind="ink" full icon="magnifyingglass" label="제목으로 찾기"';
const studyFillOk = (s: string) => count(s, 'kind="ink"') === 1 && count(s, STUDY_KEY) === 1 && count(s, STUDY_EMPTY_FILL) === 1; // 측정 키의 채움은 MeasureKey.tsx 쪽(REQ-450 홈 가드가 잰다)
test('REQ-450 · 공부 채움 키 1(측정 키) · 빈 공부 서재 1(제목으로 찾기) — 공부 서재 담기 키가 채움이 된 견본은 잡힌다', () => {
  const s = srcOf(STUDY);
  expect(studyFillOk(s)).toBe(true);
  expect(studyFillOk(cut(s, 'kind="outline" icon="magnifyingglass" label="제목으로 찾기"', 'kind="ink" icon="magnifyingglass" label="제목으로 찾기"'))).toBe(false);
  expect(studyFillOk(cut(s, STUDY_EMPTY_FILL, 'kind="outline" full icon="magnifyingglass" label="제목으로 찾기"'))).toBe(false); // 빈 서재에 채움 키 0
});

// ── UI 개편 U5a ──
// 유리 시트 위 마스크(계획 D14)는 목표 다이얼 한 곳 — MaskedView를 import하는 파일은 GoalDial.tsx 하나다(불투명 면 위는 바탕색 덮개 · U-276 물러남도 이 파일에서)
const MASKED = /from\s+['"]@react-native-masked-view\/masked-view['"]|require\(\s*['"]@react-native-masked-view\/masked-view['"]/;
test('D14 · MaskedView import는 components/GoalDial.tsx 하나뿐(다른 파일에 심은 견본은 잡힌다)', () => {
  const at = (all: { rel: string; text: string }[]) => all.filter((f) => !f.rel.startsWith(SELF) && MASKED.test(stripComments(f.text))).map((f) => f.rel);
  expect(at(ALL)).toEqual([join('components', 'GoalDial.tsx')]);
  expect(at([...ALL, { rel: join('app', 'planted.tsx'), text: "import MaskedView from '@react-native-masked-view/masked-view';" }])).toHaveLength(2);
  expect(at([...ALL, { rel: join('app', 'planted.tsx'), text: "const M = require('@react-native-masked-view/masked-view');" }])).toHaveLength(2);
});

// ── UI 개편 U5b ──
// 서재 표지 → 책 머리는 시스템 줌이다(언어 3.5 · 계획 9절) — 출발 Link.AppleZoom은 서재 한 곳 · 도착 Link.AppleZoomTarget은 책 화면 한 곳.
// 하나를 지우면 줌이 소리 없이 보통 밀어 넣기가 된다. 끌어 닫기는 시스템 몸짓 그대로 — 막는 훅(usePreventZoomTransitionDismissal)은 쓰지 않는다
const zoomOk = (all: { rel: string; text: string }[]) => {
  const src = (rel: string) => stripComments(all.find((f) => f.rel === rel)?.text ?? '');
  return count(src(LIBRARY), '<Link.AppleZoom>') === 1 && count(src(BOOK), '<Link.AppleZoomTarget>') === 1 &&
    all.filter((f) => !f.rel.startsWith(SELF) && stripComments(f.text).includes('usePreventZoomTransitionDismissal')).length === 0;
};
test('U-268 · 줌 출발은 서재 · 도착은 책 화면 한 곳씩 · 닫기 몸짓을 막지 않는다(지운 견본 · 막는 훅을 심은 견본은 잡힌다)', () => {
  expect(zoomOk(ALL)).toBe(true);
  const swap = (rel: string, from: string, to: string) => ALL.map((f) => (f.rel === rel ? { ...f, text: f.text.split(from).join(to) } : f));
  expect(zoomOk(swap(LIBRARY, '<Link.AppleZoom>', '<View>'))).toBe(false);
  expect(zoomOk(swap(BOOK, '<Link.AppleZoomTarget>', '<View>'))).toBe(false);
  expect(zoomOk([...ALL, { rel: BOOK.replace('[id]', 'planted'), text: 'usePreventZoomTransitionDismissal({});' }])).toBe(false);
});

// U5b 리뷰 I1 — 도착 표적은 첫 렌더부터 있어야 한다. 불러오는 중 갈래가 일찍 돌아가면 표적이 없어 UIKit이 표지를 화면 전체로 키운다
// (LinkZoomTransition.swift alignmentRectProvider → nil). 그래서 Book 본체에서 표적 앞의 `return (`은 화면을 그리는 하나뿐이어야 한다
const targetFirst = (s: string) => {
  const t = stripComments(s);
  const at = t.indexOf('<Link.AppleZoomTarget>');
  const before = t.slice(t.indexOf('export default function Book'), at);
  // 맨 바깥(들여쓰기 2칸) return은 화면을 그리는 하나뿐 — 안쪽 함수의 return은 4칸이라 섞이지 않는다
  const topReturns = (before.match(/^ {2}(?:if\b[^\n]*)?return\b/gm) ?? []).length;
  // 표적 바로 앞 몇 줄에 조건 감쌈(`? (` · `? <` · `&&`)이 없다
  const near = before.split('\n').slice(-4).join('\n');
  return at > 0 && count(before, 'return (') === 1 && topReturns === 1 && !/\?\s*[(<]|&&/.test(near);
};
test('U-268 · 책 화면 줌 표적은 불러오기 전에도 그려진다 — 표적 앞 일찍 돌아가는 갈래 0(심은 견본은 잡힌다)', () => {
  const real = srcOf(BOOK);
  expect(targetFirst(real)).toBe(true);
  const at = real.indexOf('\n  return (', real.indexOf('export default function Book')) + 1;
  expect(at).toBeGreaterThan(1);
  expect(targetFirst(`${real.slice(0, at)}  if (!book) {\n    return (\n      <Screen stacked />\n    );\n  }\n${real.slice(at)}`)).toBe(false);
  expect(targetFirst(`${real.slice(0, at)}  if (!book) return null;\n${real.slice(at)}`)).toBe(false); // 한 줄로 일찍 돌아감
  const T = '<Link.AppleZoomTarget>';
  const wrapped = real.replace(T, `{book ? (\n          ${T}`).replace('</Link.AppleZoomTarget>', '</Link.AppleZoomTarget>\n        ) : null}');
  expect(wrapped).not.toBe(real);
  expect(targetFirst(wrapped)).toBe(false); // 표적을 book 조건으로 감쌈
});
// U5b 리뷰 2회차 Minor 2 — 첫 프레임부터 표지 · 씻김: 서재가 제목 · 표지를 href로 실어 주고 책 화면이 그것을 첫 값으로 쓴다
test('U-268 · 서재 href에 제목 · 표지를 싣고 책 화면이 bookSeed로 받는다(지운 견본은 잡힌다)', () => {
  const wired = (lib: string, book: string) => stripComments(lib).includes('href={bookHref(') && stripComments(book).includes('bookSeed(params)');
  const lib = srcOf(LIBRARY);
  const book = srcOf(BOOK);
  expect(wired(lib, book)).toBe(true);
  expect(wired(lib.replace('href={bookHref(book)}', 'href={`/book/${book.id}`}'), book)).toBe(false);
  expect(wired(lib, book.replace('book ?? bookSeed(params)', 'book'))).toBe(false);
});

// ── UI 개편 U6 ──
// 여백 채팅 PR-3(설계 2026-12-13 §6 ③) — 띠 · 쓰는 모드 가드 REQ-461 · 462 · 458 · 459는 은퇴했다(띠 · writeMode · 칸 둘이 없다).
// 뜻은 아래 새 가드가 잇는다: 질문 자리의 AI 표시 = REQ-727 · 입력칸 다시 마운트 = REQ-730.

// ── 여백 채팅 PR-3 ──
const OWL = join('components', 'OwlTurn.tsx');
const COMPOSER = join('components', 'Composer.tsx');
const CHAT_TURNS = join('components', 'ChatTurns.tsx');

// 올빼미 차례 = 질문을 그리는 자리 — OwlTurn 함수 본문이 AiBadge를 단다(REQ-727 · R-12). 같은 파일 다른 함수로 옮기면 본문에서 빠진 것이다
const owlBadge = (s: string) => bodyOf(s, 'export function OwlTurn(').includes('<AiBadge');
test('REQ-727 · OwlTurn 본문이 AiBadge를 단다(본문에서 뺀 견본 · 같은 파일 다른 함수로 옮긴 견본은 잡힌다)', () => {
  const s = srcOf(OWL);
  expect(owlBadge(s)).toBe(true);
  const body = bodyOf(s, 'export function OwlTurn(');
  const badge = /<AiBadge\b[^>]*\/>/.exec(body)![0];
  expect(owlBadge(s.replace(body, body.replace(badge, '')))).toBe(false);
  expect(owlBadge(`${s.replace(body, body.replace(badge, ''))}\nfunction Who() {\n  return ${badge};\n}`)).toBe(false);
});

// 올빼미 말풍선 = 질문뿐(REQ-728) — OwlTurn.tsx의 한글 문구는 허용 목록 안에만 있다. 긴 조각부터 걷는다(「개」가 「개 중 」을 먼저 먹지 않게)
const OWL_COPY = ['개를 보냈어요(오래된 여백부터 뺐어요)', '하나를 고르면 그 질문에 답해요', '에 이어진 질문', '다른 질문 ', '개 중 ', '올빼미', '재료 ', '개'];
const owlCopyLeft = (s: string) => OWL_COPY.reduce((t, w) => t.split(w).join(''), s).match(/[가-힣]+/g) ?? [];
test('REQ-728 · 올빼미 차례 소스의 한글 문구가 허용 목록 안이다(「좋은 생각이에요!」를 심은 견본은 잡힌다)', () => {
  const s = srcOf(OWL);
  expect(owlCopyLeft(s)).toEqual([]);
  expect(/[가-힣]/.test(s)).toBe(true); // 스캐너가 실제로 한글 문구를 읽는다(빈 파일 초록 방지)
  expect(owlCopyLeft(`${s}\n<Txt v="aux">좋은 생각이에요!</Txt>`)).toEqual(['좋은', '생각이에요']);
  expect(owlCopyLeft(cut(s, '하나를 고르면 그 질문에 답해요', '하나를 고르면 그 질문에 답해요 — 잘하고 있어요'))).toEqual(['잘하고', '있어요']);
});

// 질문 글자 → 입력칸 · 차례 · 칸 0(REQ-729 · 설계 §5.7) — 쪽지 화면 파일의 줄마다 「쓰기」(SINK)와 「질문 글자 출처」(SRC)가 함께 있는 줄이 0
const SINK = /applyDoc\(|setDoc\(|setInitial\(|setQuoteText\(|editTurn\(|withTyped\(|appendSpoken\(|(?:docRef|quoteRef)\.current(?:\.\w+)*\s*(?:\+=|=(?!=))|(?<![.\w])edit\(|\.edit\(/;
const SRC = /\b(?:q|first)\.text\b|\.questions\b|\bfocusRef\.current\b|(?<![\w.])focus\b(?!\s*[:(])|\bquestion\b/;
const lines = (s: string) => s.split(/\r?\n/);
const leakLines = (s: string) => lines(s).filter((l) => SINK.test(l) && SRC.test(l));
const SEND_LINE = 'const next = sendTurn(docRef.current, log, was);';
test('REQ-729 · 쪽지 화면에 질문 글자를 입력칸 · 차례 · 칸에 넣는 줄이 없다(심은 견본 4개는 잡힌다 · SINK 줄이 3개 이상 읽힌다)', () => {
  const s = srcOf(NOTE);
  expect(leakLines(s)).toEqual([]);
  expect(lines(s).filter((l) => SINK.test(l)).length).toBeGreaterThanOrEqual(3); // 스캐너가 헛돌지 않는다
  expect([count(s, SEND_LINE), count(s, 'sendTurn(')]).toEqual([1, 1]); // 보내기는 한 줄 — 질문 글자는 참조로만(sendTurn · chat.test REQ-717)
  expect(lines(srcOf(COMPOSER)).filter((l) => SRC.test(l))).toEqual([]); // 입력칸 부품은 질문 출처를 모른다
  for (const planted of [
    'applyDoc(editTurn(docRef.current, i, q.text));',
    'docRef.current = { ...docRef.current, unsent: focusRef.current };',
    'edit({ doc: withTyped(docRef.current, 0, focus) });',
    'applyDoc(withTyped(docRef.current, "unsent", log.rounds[0].questions[0].text));',
    "applyDoc(withTyped(docRef.current, 'unsent', first.text));", // FOLLOW 처리의 변수 이름(리뷰 R5 — 한 줄 누출이 살아남았다)
  ]) expect([planted, leakLines(`${s}\n${planted}`).length]).toEqual([planted, 1]);
  // 음성 대조 — 칸에 focus만 쓰는 꼴은 걸리지 않는다(설계 §5.7 구현 규칙)
  expect(leakLines('void sync.current?.edit(id, pickPatch(first));\nvoid sync.current?.edit(id, { focus: null });')).toEqual([]);
});

// 입력칸은 하나 — Composer(REQ-730). 다시 마운트(key)는 조합 음절을 잃는다 — 글을 갈아 끼우는 네 함수에서만(옛 REQ-462의 뜻)
const REMOUNT_FNS = ['async function resolveConflict(', 'function putSpoken(', 'async function send(', 'function retarget('];
const remountsOnlyIn = (s: string) => {
  const per = REMOUNT_FNS.map((f) => count(bodyOf(s, f), 'setEditorKey('));
  return per.every((n) => n >= 1) && per.reduce((a, b) => a + b, 0) === count(s, 'setEditorKey(');
};
test('REQ-730 · 쪽지 화면의 입력칸은 Composer 하나다(둘째를 심으면 잡힌다)', () => {
  const s = srcOf(NOTE);
  expect(s.match(/<TextInput\b/g)).toBeNull();
  expect(srcOf(COMPOSER).match(/<TextInput\b/g)).toHaveLength(1);
  expect(count(s, '<Composer')).toBe(1);
  expect(`${s}\n<TextInput defaultValue={quoteText} />`.match(/<TextInput\b/g)).toHaveLength(1);
  expect(count(s, 'key={editorKey}')).toBe(1);
});
test('REQ-730 · 입력칸 다시 마운트는 네 함수에서만(onType에 심은 견본은 잡힌다)', () => {
  const s = srcOf(NOTE);
  expect(remountsOnlyIn(s)).toBe(true);
  expect(remountsOnlyIn(cut(s, /(function onType\(t: string\) \{)/, '$1\n    setEditorKey((k) => k + 1);'))).toBe(false);
  expect(remountsOnlyIn(cut(s, /(function retarget\(t: Target\) \{[\s\S]*?)setEditorKey\(\(k\) => k \+ 1\);/, '$1'))).toBe(false); // 고치기 시작이 새 처음 값을 안 싣는다
});

// 쪽지 전체 글은 이은 글로만 판정한다(REQ-747) — 빈 쪽지 판정 3곳(떠날 때 · save · 만드는 중 저장)이 noteText()
const DISCARD = 'shouldDiscard({ title: quoteRef.current, body: noteText(), rounds: roundsRef.current })';
const discardOk = (s: string) =>
  count(s, DISCARD) === 3 && count(s, 'shouldDiscard(') === 3 && count(s, 'const noteText = () => joinText(docRef.current);') === 1 && !/\btextRef\b/.test(s);
test('REQ-747 · 쪽지 화면의 빈 쪽지 판정 3곳이 이은 글을 본다(textRef · unsent를 심은 견본은 잡힌다)', () => {
  const s = srcOf(NOTE);
  expect(discardOk(s)).toBe(true);
  expect(discardOk(cut(s, 'body: noteText(), rounds: roundsRef.current', 'body: docRef.current.unsent, rounds: roundsRef.current'))).toBe(false);
  expect(discardOk(cut(s, 'body: noteText(), rounds: roundsRef.current', 'body: textRef.current, rounds: roundsRef.current'))).toBe(false);
  expect(discardOk(cut(s, 'const noteText = () => joinText(docRef.current);', 'const noteText = () => docRef.current.unsent;'))).toBe(false);
});
// 진입 직후 덮는 것 0(T-183 · REQ-437) — 쪽지 화면 시트는 누른 결과로만 열린다: 마운트 때 시트 state는 null. 여백 채팅 PR-3 — 질문 시트가 없어 동의 시트 하나
const NOTE_SHEET = "useState<'consent' | null>(null)";
test("REQ-437 · 쪽지 화면 마운트 때 시트 state는 null(심은 'consent' 처음 값은 잡힌다)", () => {
  const s = srcOf(NOTE);
  expect(count(s, NOTE_SHEET)).toBe(1);
  expect(count(cut(s, NOTE_SHEET, "useState<'consent' | null>('consent')"), NOTE_SHEET)).toBe(0);
});

// 쪽지 채움 키는 Composer의 보내기 원형 키 하나(REQ-450 · 여백 채팅 PR-3 — 설계 §6 ②). 화면 · 채팅 부품에 kind="ink" 리터럴 0 · 「질문 받기」는 보조 키
const NOTE_PARTS = [NOTE, CHAT_TURNS, OWL, COMPOSER];
const noteKeysOk = (src: (rel: string) => string) =>
  NOTE_PARTS.every((rel) => count(src(rel), 'kind="ink"') === 0) &&
  count(src(COMPOSER), 'accessibilityLabel="보내기"') === 1 &&
  count(src(NOTE), '<Button kind="outline" label={ask.label}') === 1;
test('REQ-450 · 쪽지 채움 키 — 보내기 원형 키 하나 · kind="ink" 리터럴 0 · 질문 받기는 보조(심은 견본은 잡힌다)', () => {
  expect(noteKeysOk(srcOf)).toBe(true);
  const plant = (at: string, f: (s: string) => string) => (rel: string) => (rel === at ? f(srcOf(rel)) : srcOf(rel));
  expect(noteKeysOk(plant(NOTE, (s) => cut(s, '<Button kind="outline" label={ask.label}', '<Button kind="ink" label={ask.label}')))).toBe(false); // 질문 받기를 채움으로
  expect(noteKeysOk(plant(OWL, (s) => `${s}\n<Button kind="ink" label="고르기" onPress={go} />`))).toBe(false);
  expect(noteKeysOk(plant(COMPOSER, (s) => `${s}\n<Pressable accessibilityLabel="보내기" />`))).toBe(false); // 보내기 둘
});

// 키보드 곡선은 보임이 바뀔 때만(REQ-474) — 칸을 옮길 때 다시 오는 keyboardWillShow가 다음 커밋에 실리지 않게.
// 여백 채팅 PR-3 — 나머지 6줄(칸 둘 setField · 접힌 줄 quoteLineLabel · 질문 시트 sheetOver)은 구조가 없어져 은퇴(입력칸 하나는 REQ-730)
const NOTE_WRITE_WIRES = ['if (up !== kbUp.current) curve(e);'];
test.each(NOTE_WRITE_WIRES)('REQ-474 · 쪽지 화면 키보드 곡선 배선 한 번: %s', (needle) => {
  expect(count(srcOf(NOTE), needle)).toBe(1);
});

// ── UI 개편 U7 ──
// 채움 키는 화면당 0~1(언어 1.1-3 · REQ-450) — 설정 · 담기 · 로그인은 0(검색은 키보드 「찾기」 · 브랜드 버튼은 키 규칙 밖).
// 계정 삭제는 세지 않는다 — 앱 계정 · 웹 계정 갈래가 서로 배타라 리터럴 2가 화면의 1이다(수동 D3 · 버리는 계정)
const NO_FILL = [join('app', 'add.tsx'), join('app', '(tabs)', 'settings.tsx'), join('app', '(auth)', 'login.tsx')];
test('REQ-450 · 설정 · 담기 · 로그인 채움 키 0 — kind="ink" 리터럴 0(심은 견본은 잡힌다)', () => {
  for (const rel of NO_FILL) expect([rel, count(srcOf(rel), 'kind="ink"')]).toEqual([rel, 0]);
  for (const rel of NO_FILL) {
    const src = srcOf(rel);
    const planted = src.replace('kind="outline"', 'kind="ink"');
    expect([rel, planted !== src, count(planted, 'kind="ink"')]).toEqual([rel, true, 1]); // 화면마다 보조 키가 있어 심기가 실제로 들어간다
  }
});

// D1 기기(2026-11-30) — Linking.openURL의 거부를 아무도 받지 않아 개발 빌드 빨간 알림(`Unable to open URL…`).
// 링크는 lib/openUrl(거부 → false)로만 연다. 여백 쓰기(margin)도 U6에서 openUrl로 옮겼다
const OPEN_URL: Row = { id: 'D1 openURL', pattern: /\bLinking\.openURL\(/, skip: [join('lib', 'openUrl.ts')], planted: "onPress={() => void Linking.openURL('https://booktimer.app/terms')}", strip: true };
test('D1 · 앱 소스에 Linking.openURL( 직접 호출 0 — openUrl로만(심은 견본 · await 꼴은 잡히고 주석은 안 잡힌다)', () => {
  expect(hits(OPEN_URL)).toEqual([]);
  const at = (text: string) => hits(OPEN_URL, [{ rel: join('app', 'planted.tsx'), text }]);
  expect(at(OPEN_URL.planted)).toHaveLength(1);
  expect(at('await Linking.openURL(`mailto:${CONTACT}`);')).toHaveLength(1);
  expect(at('// 옛 코드는 Linking.openURL(…)을 바로 불렀다')).toEqual([]);
  for (const rel of [join('app', '(tabs)', 'settings.tsx'), join('app', '(auth)', 'login.tsx'), join('app', 'account-delete.tsx'), NOTE]) {
    expect([rel, count(srcOf(rel), 'openUrl(') > 0]).toEqual([rel, true]); // 링크가 있던 화면이 실제로 openUrl을 쓴다 — 링크를 지워 초록이 되지 않게
  }
});

// ── 공부 전환 ──
// 공부 탭을 없애고 홈에서 왼→오로 밀어 공부 층을 연다(설계 2026-12-04 study-swipe-switch 개정 3 · 9절 6). 끌기 · 층 · 훅 연결은 하니스가 돌리지 않으므로 글자로 잠근다
const SWITCH = join('components', 'StudySwitch.tsx');
const TAB_SCREEN = join('components', 'TabScreen.tsx');
const TABS = join('app', '(tabs)', '_layout.tsx');
const DASH_HOOK = join('lib', 'useMeasureDashboard.ts');
const WIDGET_HOOK = join('lib', 'useWidgetIntent.ts');

test('REQ-560 · 탭 트리거는 index · library · settings 셋 · 공부 탭 파일은 없다(study 트리거를 심으면 잡힌다)', () => {
  const triggers = (s: string) => [...s.matchAll(/<NativeTabs\.Trigger name="([^"]+)"/g)].map((m) => m[1]);
  const s = srcOf(TABS);
  expect(triggers(s)).toEqual(['index', 'library', 'settings']);
  expect(triggers(cut(s, '<NativeTabs.Trigger name="settings">', '<NativeTabs.Trigger name="study"></NativeTabs.Trigger><NativeTabs.Trigger name="settings">'))).toContain('study');
  expect(ALL.some((f) => f.rel === join('app', '(tabs)', 'study.tsx'))).toBe(false);
  expect(count(s, '<StudySwitch study={<Study />}>')).toBe(1); // 덮개가 NativeTabs를 감싼다(StudySwitch는 Study를 import하지 않는다 — 순환 0)
});

// 공부는 길이 아니라 층이다 — 앱 소스에 '/study' 경로 글자가 없다(위젯 stop-study · 서재 ?shelf=study · /api/study는 걸리지 않는다)
const STUDY_ROUTE: Row = { id: 'REQ-573', pattern: /['"`]\/study\b/, skip: [], planted: "router.navigate('/study')", strip: true };
test("REQ-573 · 앱 소스에 '/study' 경로 0 · 심은 router.navigate('/study')는 잡히고 stop-study · ?shelf=study · /api/study는 안 걸린다", () => {
  expect(hits(STUDY_ROUTE)).toEqual([]);
  expect(hits(STUDY_ROUTE, [{ rel: join('app', 'planted.tsx'), text: STUDY_ROUTE.planted }])).toHaveLength(1);
  expect(hits(STUDY_ROUTE, [{ rel: join('app', 'planted.tsx'), text: "const STOP = 'booktimer://widget/stop-study'; router.push('/library?shelf=study'); request('/api/study/books');" }])).toEqual([]);
});

const GESTURE_ROOT = /<GestureHandlerRootView style=\{\{ flex: 1 \}\}>\s*<Stack /;
test('REQ-572 · REQ-574 · 루트가 Stack을 GestureHandlerRootView로 감싸고 · 로그인 화면이 되면 공부를 닫는다(빼면 잡힌다)', () => {
  const root = srcOf(join('app', '_layout.tsx'));
  expect(GESTURE_ROOT.test(root)).toBe(true);
  expect(GESTURE_ROOT.test(cut(root, '<GestureHandlerRootView style={{ flex: 1 }}>', '<View style={{ flex: 1 }}>'))).toBe(false);
  const CLOSE = /void clearSurfaces\(\);\s*studySwitch\.set\(false\);/;
  expect(CLOSE.test(root)).toBe(true);
  expect(CLOSE.test(cut(root, 'studySwitch.set(false);', ''))).toBe(false);
  expect(SIGNED_OUT.test(root)).toBe(true); // 옆 가드(REQ-364)의 꼴이 그대로다
});

const SWITCH_WIRES: { id: string; rel: string; needle: string; n: number; mutant: string }[] = [
  // 덮인 쪽은 쉰다 — 다시 읽기 · 위젯 · 알림을 보이는 쪽만(REQ-565). Study.tsx는 covered 변수를 두지 않는다(줄임 꼴이면 needle이 0)
  { id: 'REQ-565 홈은 덮이면 쉰다', rel: HOME, needle: 'covered: studyOpen', n: 3, mutant: 'covered: false' },
  { id: 'REQ-565 공부는 닫히면 쉰다', rel: STUDY, needle: 'covered: !studyOpen', n: 3, mutant: 'covered: false' },
  { id: 'REQ-565 읽기는 덮이지 않았을 때만', rel: DASH_HOOK, needle: 'if (!covered.current) void load();', n: 1, mutant: 'void load();' },
  { id: 'REQ-565 덮임 ref = p.covered', rel: DASH_HOOK, needle: 'covered.current = !!p.covered;', n: 1, mutant: 'covered.current = false;' },
  { id: 'REQ-565 자정 다시 읽기도 덮이지 않았을 때만', rel: DASH_HOOK, needle: 'if (rolled && inflight.current === 0 && !covered.current) void load();', n: 1, mutant: 'if (rolled && inflight.current === 0) void load();' },
  { id: 'REQ-565 덮인 홈은 햅틱을 내지 않는다', rel: HOME, needle: 'if (m && focused && !studyOpen) haptic(kindOf(m));', n: 1, mutant: 'if (m && focused) haptic(kindOf(m));' },
  { id: 'REQ-565 앞으로 올 때 읽기', rel: DASH_HOOK, needle: "s === 'active' && read()", n: 1, mutant: "s === 'active' && void load()" },
  { id: 'REQ-565 포커스 읽기', rel: DASH_HOOK, needle: 'useFocusEffect(useCallback(() => read(), [read]));', n: 1, mutant: 'useFocusEffect(useCallback(() => void load(), [load]));' },
  { id: 'REQ-565 걷힐 때 한 번 읽기', rel: DASH_HOOK, needle: 'if (wasCovered.current && !p.covered) void load();', n: 1, mutant: '' },
  { id: 'REQ-565 알림은 덮이지 않은 쪽만', rel: DASH_HOOK, needle: 'if (p.covered) return;', n: 1, mutant: '' },
  { id: 'REQ-565 알림 계기에 covered', rel: DASH_HOOK, needle: '}, [noticeVersion, focused, p.covered]);', n: 1, mutant: '}, [noticeVersion, focused]);' },
  { id: 'REQ-565 위젯은 덮이지 않은 쪽만', rel: WIDGET_HOOK, needle: 'if (!p.ready || !focused || p.covered) return;', n: 1, mutant: 'if (!p.ready || !focused) return;' },
  // 끌기(REQ-562 · 563) — 단위 테스트는 함수만 본다 · 부르는 자리를 이것이 잠근다
  { id: 'REQ-562 활성 때 이동을 뺀다', rel: SWITCH, needle: 'progressOf(start.value, e.translationX, tx0.value, w.value)', n: 1, mutant: 'progressOf(start.value, e.translationX, 0, w.value)' },
  { id: 'REQ-562 닿는 순간 · 활성 순간 정착을 멈춘다', rel: SWITCH, needle: 'cancelAnimation(p);', n: 2, mutant: '' },
  { id: 'REQ-562 활성 없이 끝난 손만 되돌린다', rel: SWITCH, needle: 'if (!active.value && p.value !== target.value)', n: 1, mutant: 'if (p.value !== target.value)' },
  { id: 'REQ-562 층은 왼쪽 밖에서 닫힌다', rel: SWITCH, needle: '(p.value - 1) * w.value', n: 1, mutant: '(1 - p.value) * w.value' },
  { id: 'REQ-562 표본 속도는 오른쪽이 공부 쪽', rel: SWITCH, needle: '(x - px.value)', n: 1, mutant: '(px.value - x)' },
  { id: 'REQ-562 정착은 목표를 넘지 않는다', rel: SWITCH, needle: 'overshootClamping: true', n: 1, mutant: 'overshootClamping: false' },
  { id: 'REQ-562 정착 덮개는 움직이는 동안만 받는다', rel: SWITCH, needle: "pointerEvents={moving ? 'auto' : 'none'}", n: 1, mutant: 'pointerEvents="none"' },
  { id: 'REQ-562 정착 덮개를 단다', rel: SWITCH, needle: '<SettleCatcher />', n: 1, mutant: '' },
  { id: 'REQ-562 움직임 = 진행값이 목표와 다름', rel: SWITCH, needle: '() => p.value !== target.value,', n: 1, mutant: '() => false,' },
  { id: 'REQ-561 놓은 속도를 정착에 잇는다', rel: SWITCH, needle: 'animateTo(p, to, t, w.value > 0 ? toward / w.value : 0)', n: 1, mutant: 'animateTo(p, to, t)' },
  { id: 'REQ-563 두 방향을 받는다', rel: SWITCH, needle: 'activeOffsetX: [-SWITCH_SLOP, SWITCH_SLOP]', n: 1, mutant: 'activeOffsetX: -SWITCH_SLOP' },
  { id: 'REQ-561 끊긴 손은 속도 0', rel: SWITCH, needle: 'releaseVelocity(!e.canceled, now - pt.value, now - d0.value,', n: 1, mutant: 'releaseVelocity(true, now - d0.value, now - pt.value,' },
  { id: 'REQ-561 표본 창', rel: SWITCH, needle: 'if (now - pt.value >= SAMPLE_MS)', n: 1, mutant: 'if (true)' },
  // 첫 사용 안내(REQ-569)
  { id: 'REQ-569 배움은 손으로 밀어 연 순간만', rel: SWITCH, needle: 'scheduleOnRN(commit, to, learnedBy(start.value, to))', n: 1, mutant: 'scheduleOnRN(commit, to, learnedBy(p.value, to))' },
  { id: 'REQ-569 홈이 보인 날만 센다', rel: SWITCH, needle: 'if (visible && focused && !open) seen(day)', n: 1, mutant: 'if (visible) seen(day)' },
  { id: 'REQ-569 같은 날은 같은 객체', rel: SWITCH, needle: 'hintSeen(s, day)', n: 1, mutant: 's' },
  { id: 'REQ-569 저장한다', rel: SWITCH, needle: 'AsyncStorage.setItem(HINT_KEY', n: 1, mutant: 'AsyncStorage.removeItem(HINT_KEY' },
  { id: 'REQ-569 다 빠진 뒤 줄째 걷는다', rel: SWITCH, needle: 'scheduleOnRN(setKept, false)', n: 1, mutant: '' },
  // 열림 · 층 접근성(REQ-564 · 568)
  { id: 'REQ-564 열림 효과는 settleFor 하나로', rel: SWITCH, needle: 'settleFor(target.value, open)', n: 1, mutant: '(open ? 1 : 0)' },
  { id: 'REQ-564 열린 층은 모달', rel: SWITCH, needle: 'accessibilityViewIsModal={open}', n: 1, mutant: '' },
  { id: 'REQ-564 닫힌 층은 숨김', rel: SWITCH, needle: 'accessibilityElementsHidden={!open}', n: 1, mutant: '' },
  { id: 'REQ-564 닫힌 층은 누름 0', rel: SWITCH, needle: "pointerEvents={open ? 'auto' : 'none'}", n: 1, mutant: 'pointerEvents="auto"' },
  { id: 'REQ-564 문지르기 = 닫기', rel: SWITCH, needle: 'onAccessibilityEscape={() => studySwitch.set(false)}', n: 1, mutant: '' },
  { id: 'REQ-568 큰 제목 동작 이름', rel: TAB_SCREEN, needle: "label: p.switchTo === 'study' ? '공부로 전환' : '독서로 전환'", n: 1, mutant: "label: '공부로 전환'" },
  { id: 'REQ-568 큰 제목 동작 = 열림 바꾸기', rel: TAB_SCREEN, needle: "e.nativeEvent.actionName === 'switch' && studySwitch.set(p.switchTo === 'study')", n: 1, mutant: "e.nativeEvent.actionName === 'switch'" },
  { id: 'REQ-575 보이는 쪽만 맨 위로', rel: TAB_SCREEN, needle: 'scrollsToTop={shown}', n: 1, mutant: '' },
  { id: 'REQ-575 보이는 쪽 = 열림과 화면 방향', rel: TAB_SCREEN, needle: "const shown = p.switchTo === 'reading' ? open : !open;", n: 1, mutant: 'const shown = true;' },
  // 가로 스크롤 뷰는 맨 위로가 쓸모없다 — 끄면 상태 바 누름이 세로 스크롤 뷰 하나로만 간다
  { id: 'REQ-575 서재 가로 선반은 맨 위로 끔', rel: LIBRARY, needle: 'scrollsToTop={false}', n: 1, mutant: '' },
  { id: 'REQ-575 목표 다이얼은 맨 위로 끔', rel: join('components', 'GoalDial.tsx'), needle: 'scrollsToTop={false}', n: 1, mutant: '' },
  { id: 'REQ-575 보이는 쪽이 되면 큰 제목 초점', rel: TAB_SCREEN, needle: "sendAccessibilityEvent(title.current, 'focus')", n: 1, mutant: '' },
  { id: 'REQ-560 홈이 끌기를 단다', rel: HOME, needle: 'switchTo="study" aside={<StudyHint />}', n: 2, mutant: '' },
  { id: 'REQ-560 공부 층이 끌기를 단다', rel: STUDY, needle: 'switchTo="reading"', n: 2, mutant: '' },
  // 독서 측정 중 띠(REQ-576) — 늘 그리고 · 소리 내 읽기만 공부가 열렸을 때 · 독서가 끝나면 막힘 띠를 걷는다
  { id: 'REQ-576 띠는 열림과 무관하게 그린다', rel: STUDY, needle: '!measuring && dash.hasActiveSession ?', n: 1, mutant: '!measuring && dash.hasActiveSession && studyOpen ?' },
  { id: 'REQ-576 소리는 열렸을 때만', rel: STUDY, needle: 'announce={studyOpen}', n: 1, mutant: '' },
  { id: 'REQ-576 Notice가 announce를 따른다', rel: join('components', 'ui.tsx'), needle: 'if (p.announce !== false)', n: 1, mutant: 'if (true)' },
  { id: 'REQ-576 독서가 끝나면 막힘 띠를 걷는다', rel: STUDY, needle: 'if (!dash?.hasActiveSession) setNotice((n) => (n?.message === BUSY_ELSEWHERE ? null : n));', n: 1, mutant: 'setNotice((n) => (n?.message === BUSY_ELSEWHERE ? null : n));' },
  { id: 'REQ-576 덮인 홈의 띠는 소리 내지 않는다', rel: HOME, needle: 'announce={!studyOpen}', n: 1, mutant: '' },
  { id: 'REQ-576 정보 띠를 하우징 아래 자리에 꽂는다', rel: STUDY, needle: "band(measuring ? 'any' : 'bar') ?? pre", n: 1, mutant: "band(measuring ? 'any' : 'bar')" },
  { id: 'REQ-576 빈 서재에도 꽂는다', rel: STUDY, needle: "notice={band('any') ?? pre}", n: 1, mutant: "notice={band('any')}" },
  { id: 'REQ-565 덮인 홈의 달성 글은 띠로', rel: HOME, needle: 'if (step.message && box && focused && !studyOpen) setGoalNote(step.message);', n: 1, mutant: 'if (step.message && box && focused) setGoalNote(step.message);' },
  // 리뷰 2회차 — 화면에 바로 닿는 연결(돌연변이가 초록이던 자리)
  { id: 'REQ-561 switchTo면 끌기로 감싼다', rel: TAB_SCREEN, needle: 'return p.switchTo ? (', n: 1, mutant: 'return false ? (' },
  { id: 'REQ-561 감싸는 것은 SwitchPan', rel: TAB_SCREEN, needle: '<SwitchPan>', n: 1, mutant: '<>' },
  { id: 'REQ-569 머리가 aside를 그린다', rel: TAB_SCREEN, needle: '{p.aside}', n: 1, mutant: '' },
  // 홈 머리 글 빼기(2026-12-12) — 화면에서 숨기되 VoiceOver 머리(「공부로 전환」 동작 · REQ-568 초점)는 남긴다
  { id: '홈은 제목을 숨긴다', rel: HOME, needle: 'title="홈" hideTitle', n: 2, mutant: 'title="홈"' },
  { id: '숨긴 제목은 글색만 투명', rel: TAB_SCREEN, needle: "style={p.hideTitle ? { color: 'transparent' } : undefined}", n: 1, mutant: '' },
  { id: 'REQ-568 숨긴 제목도 머리를 그린다', rel: TAB_SCREEN, needle: '{heading}', n: 1, mutant: '' },
  { id: '숨긴 제목은 누름을 막지 않는다', rel: TAB_SCREEN, needle: "<View pointerEvents=\"none\" style={{ position: 'absolute', top: space[2] + lift", n: 1, mutant: "<View style={{ position: 'absolute', top: space[2] + lift" },
  { id: 'REQ-568 선택된 탭 제목에만 초점(I4)', rel: TAB_SCREEN, needle: 'if (shown && !was.current && focused && title.current)', n: 1, mutant: 'if (shown && !was.current && title.current)' },
  { id: 'REQ-563 세로가 먼저면 스크롤 몫', rel: SWITCH, needle: 'failOffsetY: [-SWITCH_SLOP, SWITCH_SLOP]', n: 1, mutant: '' },
  { id: 'REQ-562 덮개 켜짐을 움직임에 맞춘다', rel: SWITCH, needle: 'scheduleOnRN(setMoving, now)', n: 1, mutant: 'scheduleOnRN(setMoving, false)' },
  { id: 'REQ-578 폭이 바뀌면 끌기 폭도', rel: SWITCH, needle: 'w.value = width;', n: 1, mutant: '' },
  { id: 'REQ-569 늦은 읽기는 배움을 덮지 않는다', rel: SWITCH, needle: 'setHint((s) => s ?? parseHint(raw))', n: 1, mutant: 'setHint(parseHint(raw))' },
  { id: 'REQ-564 어둡게 세기 = 진행', rel: SWITCH, needle: 'const dim = useAnimatedStyle(() => ({ opacity: p.value }));', n: 1, mutant: 'const dim = useAnimatedStyle(() => ({ opacity: 1 }));' },
  { id: 'REQ-564 닫힌 층은 보이지 않는다', rel: SWITCH, needle: 'p.value > 0 ? 1 : 0', n: 1, mutant: '1' },
  // 어둡게 층 · 앞 가장자리 둘 — 누름 0(REQ-580)
  { id: 'REQ-580 어둡게 층 · 가장자리는 누름 0', rel: SWITCH, needle: 'pointerEvents="none"', n: 2, mutant: '' },
  // 메모하지 않으면 측정 중 1초마다 끌기 처리기를 풀었다 다시 건다 — 그 틈의 END가 버려질 수 있다
  { id: 'REQ-562 commit은 렌더 사이에 같은 함수', rel: SWITCH, needle: 'const commit = useCallback((to: 0 | 1, learned: boolean)', n: 1, mutant: 'const commit = ((to: 0 | 1, learned: boolean)' },
];
test.each(SWITCH_WIRES)('공부 전환 · $id(돌연변이를 심으면 잡힌다)', ({ rel, needle, n, mutant }) => {
  const s = srcOf(rel);
  expect(count(s, needle)).toBe(n);
  const mutated = s.replace(needle, mutant);
  expect(mutated).not.toBe(s);
  expect(count(mutated, needle)).not.toBe(n);
});

/** usePanGesture({ 의 객체 글(여는 { 부터 짝 맞는 }까지) — 없으면 '' */
const panObject = (s: string) => {
  const at = s.indexOf('usePanGesture({');
  if (at < 0) return '';
  const open = at + 'usePanGesture('.length;
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return s.slice(open, i + 1);
  }
  return '';
};
// worklet이 props를 잡으면 children(FiberNode)까지 복사하려다 「Cannot copy value of type FiberNode」가 쏟아진다(S0 실측 · 3.11) — 낱말이 아니라 필드 읽기를 잠근다
const READS_PROPS = /\.\s*(?:side|children)\b|\bprops\b/;
test('REQ-562 · 끌기 콜백은 props 필드를 읽지 않고 · UIKit 속도(velocityX)를 쓰지 않는다(심은 견본은 잡힌다)', () => {
  const s = srcOf(SWITCH);
  const obj = panObject(s);
  expect(obj).toContain('onDeactivate'); // 빈 조각이면 늘 초록
  expect(READS_PROPS.test(obj)).toBe(false);
  for (const planted of ['props.side', 'p.side', 'p.children']) expect(READS_PROPS.test(panObject(cut(s, 'onFinalize: () => {', `onFinalize: () => { const k = ${planted};`)))).toBe(true);
  expect(count(s, 'velocityX')).toBe(0);
  expect(/\bvelocityX\b/.test(cut(s, 'const now = performance.now();', 'const toward = e.velocityX; const now = performance.now();'))).toBe(true);
});

test('REQ-569 · 안내 글은 VoiceOver에서 숨기고 · 큰 제목 동작은 배움이 아니다(심은 견본은 잡힌다)', () => {
  const hint = bodyOf(srcOf(SWITCH), 'export function StudyHint(');
  expect(hint).toContain('밀어서 공부'); // 빈 조각이면 늘 초록
  expect(count(hint, 'accessibilityElementsHidden importantForAccessibility="no-hide-descendants"')).toBe(1);
  expect(count(cut(hint, 'accessibilityElementsHidden importantForAccessibility="no-hide-descendants"', ''), 'accessibilityElementsHidden')).toBe(0);
  const screen = srcOf(TAB_SCREEN);
  expect(/\blearn/.test(screen)).toBe(false);
  expect(/\blearn/.test(cut(screen, "e.nativeEvent.actionName === 'switch' && ", "e.nativeEvent.actionName === 'switch' && learn() && "))).toBe(true);
});

// ── UI 개편 U8 ──

// ── 여백 말로 쓰기(설계 2026-11-23 · 11-30) ──
const DICT_HOOK = join('lib', 'useDictation.ts');
// 패키지 JS는 import 때 requireNativeModule로 던진다 — 모듈이 없는 바이너리(1.3.0)에서 쪽지 화면이 통째로 깨진다(REQ-513). 타입 import만 된다
const SR_VALUE = /\b(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s+['"]expo-speech-recognition[^'"]*['"]|\bimport\s+['"]expo-speech-recognition|\brequire\(\s*['"]expo-speech-recognition|\bimport\(\s*['"]expo-speech-recognition/;
const SR_REQUIRED = /\brequireNativeModule(?:<[^>]*>)?\(\s*['"]ExpoSpeechRecognition['"]/;
const SR_OPTIONAL = /requireOptionalNativeModule(?:<[^>]*>)?\(\s*['"]ExpoSpeechRecognition['"]/g;
const voiceModuleOk = (all: { rel: string; text: string }[]) => {
  const src = all.filter((f) => !f.rel.startsWith(SELF)).map((f) => ({ rel: f.rel, s: stripComments(f.text) }));
  const optional = src.flatMap((f) => (f.s.match(SR_OPTIONAL) ?? []).map(() => f.rel));
  return src.every((f) => !SR_VALUE.test(f.s) && !SR_REQUIRED.test(f.s)) && optional.length === 1 && optional[0] === DICT_HOOK;
};
const withFile = (rel: string, f: (t: string) => string) => ALL.map((x) => (x.rel === rel ? { ...x, text: f(x.text) } : x));
test("REQ-513 · 모듈이 없는 바이너리에서도 쪽지 화면이 뜬다 — 앱 소스에 expo-speech-recognition 값 import 0(타입만) · requireOptionalNativeModule('ExpoSpeechRecognition')는 lib/useDictation.ts에 한 번(심은 견본은 잡힌다)", () => {
  expect(voiceModuleOk(ALL)).toBe(true);
  expect(voiceModuleOk(withFile(NOTE, (t) => `import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';\n${t}`))).toBe(false);
  expect(voiceModuleOk(withFile(NOTE, (t) => `${t}\nconst M = requireNativeModule('ExpoSpeechRecognition');`))).toBe(false);
  expect(voiceModuleOk(withFile(NOTE, (t) => `${t}\nconst M = require('expo-speech-recognition');`))).toBe(false);
  expect(voiceModuleOk(withFile(NOTE, (t) => `${t}\nconst M = requireOptionalNativeModule('ExpoSpeechRecognition');`))).toBe(false); // 두 곳에서 읽는다
  expect(voiceModuleOk(withFile(NOTE, (t) => `import 'expo-speech-recognition';\n${t}`))).toBe(false); // 부수 효과 import도 패키지 JS를 읽는다
  expect(voiceModuleOk(withFile(join('lib', 'dictation.ts'), (t) => `${t}\nexport { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';`))).toBe(false); // 다시 내보내기
  expect(voiceModuleOk(withFile(NOTE, (t) => `import type { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';\n${t}`))).toBe(true); // 음성 대조 — 타입만
  expect(voiceModuleOk(withFile(join('lib', 'dictation.ts'), (t) => `${t}\nexport type { ExpoSpeechRecognitionErrorCode } from 'expo-speech-recognition';`))).toBe(true); // 음성 대조 — 타입 다시 내보내기
});

// 서버 길(REQ-506 · 설계 8.0) — 모듈은 ko-KR 기기 안이 안 되는 기기에서 기기 안 요청을 말없이 서버 요청으로 바꾼다. 마이크 권한 뒤 · 모듈 시작 앞에서 ⓐ 게이트를 다시 본다
const SPEECH_PERMISSION = /\b(?:requestPermissionsAsync|getPermissionsAsync|requestSpeechRecognizerPermissionsAsync|getSpeechRecognizerPermissionsAsync)\b/;
const serverPathOk = (h: string) => {
  const st = bodyOf(h, 'async function start(');
  const mic = st.indexOf('requestMicrophonePermissionsAsync');
  const gate = st.indexOf('gate()');
  const begin = st.indexOf('SR.start(');
  return (
    mic >= 0 && mic < gate && gate < begin &&
    count(st, 'SR.start({ ...START_OPTIONS, contextualStrings: cb.current.hints });') === 1 && // 호출 전체를 글자째 — 펼친 뒤 덮어쓰기도 잡는다
    count(h, 'requiresOnDeviceRecognition') === 0 &&
    count(h, 'SR.start(') === 1 &&
    count(h, 'voiceReady(') === 1 &&
    bodyOf(h, 'function gate(').includes('voiceReady(') &&
    count(h, 'useState(gate)') === 1 &&
    !SPEECH_PERMISSION.test(h)
  );
};
test('REQ-506 · 서버 길 — start는 마이크 권한 뒤 gate()를 지나야 SR.start를 부르고 START_OPTIONS를 편다 · 키는 gate 값 · 음성 인식 권한 API 0(심은 견본은 잡힌다)', () => {
  const h = srcOf(DICT_HOOK);
  expect(serverPathOk(h)).toBe(true);
  expect(serverPathOk(cut(h, /\n[^\n]*if \(!gate\(\)\) return fail\('unsupported'\);/, ''))).toBe(false); // 시작 직전 게이트를 지운 견본
  expect(serverPathOk(cut(h, /SR\.start\(\{ \.\.\.START_OPTIONS,[^)]*\)/, "SR.start({ lang: 'ko-KR' })"))).toBe(false); // 기기 안 필수를 빼는 길
  expect(serverPathOk(cut(h, 'contextualStrings: cb.current.hints }', 'contextualStrings: cb.current.hints, requiresOnDeviceRecognition: false }'))).toBe(false); // 펼친 뒤 덮어쓰는 길(V0 서버 대조군 꼴)
  expect(serverPathOk(`${h}\nSTART_OPTIONS.requiresOnDeviceRecognition = false;`)).toBe(false); // 설정을 고쳐 쓰는 길
  expect(serverPathOk(cut(h, 'useState(gate)', 'useState(() => SR !== null)'))).toBe(false); // 키가 게이트를 안 본다
  expect(serverPathOk(cut(h, 'setPhase(\'starting\');', "setPhase('starting');\n  await SR.requestPermissionsAsync();"))).toBe(false); // 음성 인식 권한 창
});

// 떠날 때 정리(REQ-508) — 듣는 중 떠나면 들은 말을 먼저 넣는다. 저장 타이머 지우기 · 빈 쪽지 판정보다 앞이고, 화면의 AppState 구독은 하나(가드 「A1 리뷰 1 · 12」가 첫 구독으로 본문을 찾는다)
const leaveCommitOk = (s: string) => {
  const cleanup = bodyOf(s.slice(s.indexOf("AppState.addEventListener('change'")), 'return () =>');
  const at = cleanup.indexOf('dict.commitNow()');
  return count(cleanup, 'dict.commitNow()') === 1 && at >= 0 && at < cleanup.indexOf('clearTimeout(timer.current)') && at < cleanup.indexOf('shouldDiscard(') && count(s, 'AppState.addEventListener(') === 1;
};
test('REQ-508 · 떠날 때 정리는 들은 말을 먼저 넣는다 — 정리 본문에 dict.commitNow()가 한 번 · clearTimeout(timer.current) · shouldDiscard(보다 앞 · 화면 파일의 AppState 구독은 하나(뒤로 옮긴 견본 · 구독을 더한 견본은 잡힌다)', () => {
  const s = srcOf(NOTE);
  expect(leaveCommitOk(s)).toBe(true);
  const moved = cut(cut(s, /\n[^\n]*dict\.commitNow\(\);/, ''), 'pendingLeave.set(', 'dict.commitNow();\n      pendingLeave.set(');
  expect(leaveCommitOk(moved)).toBe(false);
  expect(leaveCommitOk(`${s}\nconst sub2 = AppState.addEventListener('change', () => undefined);`)).toBe(false);
});

// 듣기 연결(REQ-508 · REQ-509) — 넣은 뒤엔 TAKEN(늦은 결과 · 끝 사건이 다시 넣지 않게) · 권한을 기다리는 사이 떠나면 시작하지 않는다 ·
// 시작 전 오류(끝 사건 없이 오류만)는 잠금을 푼다 · nomatch도 못 들음이다
const dictWiresOk = (h: string) => {
  const commit = bodyOf(h, 'const commitNow = useRef(');
  const st = bodyOf(h, 'async function start(');
  const mic = st.indexOf('await SR.requestMicrophonePermissionsAsync');
  const alive = st.indexOf('if (!alive.current) return;');
  const begin = st.indexOf('SR.start(');
  const reset = st.indexOf('heard.current = EMPTY_HEARD'); // 백그라운드의 TAKEN을 푸는 곳은 여기 하나(쉬는 중엔 끝 사건이 없다)
  const end = bodyOf(h, "SR.addListener('end'");
  return (
    count(commit, 'heard.current = TAKEN') === 1 &&
    !commit.includes('EMPTY_HEARD') &&
    count(commit, 'if (t) cb.current.onText(t)') === 1 &&
    count(commit, 'SR?.abort()') === 1 &&
    count(h, "if (st === 'background') commitNow();") === 1 &&
    count(end, 'if (t) cb.current.onText(t)') === 1 &&
    count(end, 'releaseSession()') === 1 &&
    count(bodyOf(h, 'const once = SR.addListener('), 'releaseSession()') === 1 &&
    count(bodyOf(h, "SR.addListener('error'"), 'if (heard.current.taken) return;') === 1 &&
    count(bodyOf(h, "SR.addListener('nomatch'"), '!heard.current.taken') === 1 &&
    count(st, 'heard.current = EMPTY_HEARD') === 1 && st.indexOf('gate()') < reset && reset < begin &&
    mic >= 0 && mic < alive && alive < begin &&
    count(h, 'alive.current = false') === 1 &&
    count(h, 'alive.current = true') === 1 &&
    count(bodyOf(h, "SR.addListener('error'"), "if (phase.current === 'starting') setPhase('idle');") === 1 &&
    count(h, "SR.addListener('nomatch'") === 1
  );
};
test('REQ-508 · REQ-509 · 듣기 연결 — 넣은 뒤엔 TAKEN · 떠난 뒤엔 시작하지 않는다 · 시작 전 오류는 잠금을 푼다 · nomatch도 듣는다(갈래를 지운 견본은 잡힌다)', () => {
  const h = srcOf(DICT_HOOK);
  expect(dictWiresOk(h)).toBe(true);
  expect(dictWiresOk(cut(h, 'heard.current = TAKEN', 'heard.current = EMPTY_HEARD'))).toBe(false);
  expect(dictWiresOk(cut(h, /\n[^\n]*if \(!alive\.current\) return;/, ''))).toBe(false);
  expect(dictWiresOk(cut(h, "if (phase.current === 'starting') setPhase('idle');", ''))).toBe(false);
  expect(dictWiresOk(cut(h, "SR.addListener('nomatch'", "SR.addListener('speechend'"))).toBe(false);
  expect(dictWiresOk(cut(h, /heard\.current = EMPTY_HEARD;(\s*setLive\(''\);\s*try)/, '$1'))).toBe(false); // 시작이 TAKEN을 안 푼다 — 백그라운드 한 번 뒤 말로 쓰기가 조용히 버려진다
  expect(dictWiresOk(cut(h, 'if (t) cb.current.onText(t);', ''))).toBe(false); // commitNow가 안 넣는다(첫 자리 = commitNow)
  expect(dictWiresOk(cut(h, "if (phase.current !== 'idle') SR?.abort();", ''))).toBe(false); // commitNow가 마이크를 안 끈다
  expect(dictWiresOk(cut(h, "if (st === 'background') commitNow();", ''))).toBe(false); // 백그라운드에서 안 넣고 안 끈다
  expect(dictWiresOk(cut(h, /(setPhase\('idle'\);\s*)if \(t\) cb\.current\.onText\(t\);/, '$1'))).toBe(false); // 끝 사건이 안 넣는다
  expect(dictWiresOk(cut(h, /(cb\.current\.onText\(t\);\s*)releaseSession\(\);/, '$1'))).toBe(false); // 끝 사건이 세션을 안 놓는다(REQ-511)
  expect(dictWiresOk(cut(h, /(once\.remove\(\);\s*)releaseSession\(\);/, '$1'))).toBe(false); // 떠날 때 세션을 안 놓는다(REQ-511)
  expect(dictWiresOk(cut(h, 'if (heard.current.taken) return;', ''))).toBe(false); // 넣은 뒤 오류를 알린다(REQ-507)
  expect(dictWiresOk(cut(h, '!heard.current.taken && ', ''))).toBe(false); // 넣은 뒤 못 들음을 알린다(REQ-507)
});

// 쪽지 화면 말로 쓰기 연결(REQ-502 · REQ-509) — 들은 말은 저장 길(edit)을 탄다(빠지면 칸엔 보이고 기존 쪽지를 떠날 때 옛 칸이 간다) ·
// 듣는 동안 입력칸 · 내보내기 잠금 · 누르면 칸을 놓고 한 틱 뒤 듣는다(하드웨어 키보드).
// 여백 채팅 PR-3 — applyText → applyDoc · 입력칸은 Composer 하나 · 마이크는 입력칸 도구 줄로 옮겨 키보드 위에도 보인다(시안 ② — `{!keyboard && dict.ready ? (` 은퇴)
const noteVoiceWiresOk = (s: string, composer: string) => {
  const put = bodyOf(s, 'function putSpoken(');
  const a = put.indexOf('applyDoc(');
  const b = put.indexOf('setEditorKey(');
  const c = put.indexOf('edit({ doc: next })');
  const go = bodyOf(s, 'async function startDictation(');
  const d = go.indexOf('Keyboard.dismiss()');
  const t = go.indexOf('await nextTick()');
  const st = go.indexOf('dict.start()');
  return (
    a >= 0 && a < b && b < c &&
    d >= 0 && d < t && t < st &&
    count(composer, 'editable={!locked}') === 1 &&
    count(s, 'locked={locked}') === 1 &&
    count(s, 'const exportOff = !canExport || locked;') === 1
  );
};
test('REQ-502 · REQ-509 · 쪽지 화면 말로 쓰기 — 들은 말은 applyDoc → setEditorKey → edit 순 · 마이크 키는 칸을 놓고 한 틱 뒤 듣는다 · 듣는 동안 입력칸 · 내보내기 잠금(지운 견본은 잡힌다)', () => {
  const s = srcOf(NOTE);
  const c = srcOf(COMPOSER);
  expect(noteVoiceWiresOk(s, c)).toBe(true);
  const put = bodyOf(s, 'function putSpoken(');
  expect(noteVoiceWiresOk(s.replace(put, cut(put, /\n[^\n]*edit\(\{ doc: next \}\);/, '')), c)).toBe(false); // 저장 길을 안 탄다
  expect(noteVoiceWiresOk(cut(s, /(async function startDictation\(\) \{\s*)Keyboard\.dismiss\(\);/, '$1'), c)).toBe(false); // 하드웨어 키보드 칸을 안 놓는다
  expect(noteVoiceWiresOk(s, cut(c, 'editable={!locked}', 'editable'))).toBe(false); // 입력칸이 안 잠긴다
  expect(noteVoiceWiresOk(cut(s, 'locked={locked}', 'locked={false}'), c)).toBe(false); // 화면이 잠금을 안 넘긴다
  expect(noteVoiceWiresOk(cut(s, 'const exportOff = !canExport || locked;', 'const exportOff = !canExport;'), c)).toBe(false); // 듣는 동안 내보내기
});

// ── 1.4.0 응원 — 앱 결제 모듈의 네이티브 구조(설계 2026-12-16 §5.2 · REQ-07 · REQ-23). Swift는 jest가 못 돌리니 소스로 본다 ─────────
describe('1.4.0 응원 (설계 2026-12-16)', () => {
  const SWIFT = resolve(APP_SRC, '..', 'modules', 'store-kit', 'ios', 'StoreKitBridgeModule.swift');
  const swift = () => stripComments(readFileSync(SWIFT, 'utf8'));
  const finishOk = (s: string) => count(s, '.finish()') === 1 && count(bodyOf(s, 'AsyncFunction("finish")'), '.finish()') === 1;
  const tokenOk = (s: string) =>
    count(s, '.appAccountToken(') === 1 && count(s, 'throw BadTokenException()') === 1 && count(s, 'purchase(confirmIn: scene, options: options)') === 1;

  test('REQ-07 · 네이티브 소스에서 finish()를 부르는 곳은 AsyncFunction("finish") 안 한 곳뿐(하나 더 심거나 옮기면 잡힌다)', () => {
    const s = swift();
    expect(finishOk(s)).toBe(true);
    expect(finishOk(cut(s, 'case .success(let r):', 'case .success(let r): await r.unsafePayloadValue.finish();'))).toBe(false); // 구매 성공에서 스스로 끝냄
    expect(finishOk(cut(s, 'await t.finish()', 'await t.finish(); await t.finish()'))).toBe(false);
  });

  test('REQ-23 · 네이티브 구매는 연결값을 구매 옵션에 싣는다(옵션을 빼거나 UUID 검사를 빼면 잡힌다)', () => {
    const s = swift();
    expect(tokenOk(s)).toBe(true);
    expect(tokenOk(cut(s, 'purchase(confirmIn: scene, options: options)', 'purchase(confirmIn: scene)'))).toBe(false);
    expect(tokenOk(cut(s, 'throw BadTokenException()', 'return ["status": "cancelled"]'))).toBe(false);
  });

  test('응원 REQ-09 · 앱 문구에 기부 · 후원이 없다(3.2.2(iv) 자선 오해 — 심은 견본은 잡힌다)', () => {
    const row = ROWS.find((r) => r.id === '응원 REQ-09 기부 · 후원');
    expect(row).toBeDefined();
    expect(hits(row!)).toEqual([]);
    // 갈래마다 양성 대조 — 「기부」를 패턴에서 빼면 여기서 걸린다. 주석의 낱말은 걸리지 않는다
    expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: "const TIP = '기부하기';" }])).toHaveLength(1);
    expect(hits(row!, [{ rel: join('app', 'planted.tsx'), text: '// 기부 · 후원이라 쓰지 않는다' }])).toEqual([]);
  });
});
