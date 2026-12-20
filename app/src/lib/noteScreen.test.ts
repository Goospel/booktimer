// 공부 필기 화면 제어기(설계 2026-12-21 §5.7 · T6b) — 진짜 studyNoteSync + Map 가짜 kv + 가짜 api · 편집기 포트 · 타이머(손으로 돌린다).
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

import { ApiError, NetworkError } from '../api/client';
import type { StudyNoteView } from '../api/types';
import { spokenMarkdown } from '../studyNotes/spoken';
import type { KV } from './draftSync';
import { LOAD_FAIL, NOTE_GONE, noteScreen, type NoteUi } from './noteScreen';
import { BOOK_GONE, type NoteApi, noteLeaving, OFFLINE, studyNoteSync } from './studyNoteSync';

function memoryKV(): KV & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => void map.set(k, v),
    removeItem: async (k) => void map.delete(k),
    getAllKeys: async () => [...map.keys()],
  };
}
const view = (p: Partial<StudyNoteView> = {}): StudyNoteView => ({ id: 70, bookId: 3, title: null, body: '서버 글', revision: 1, updatedAt: '2026-12-21T05:00:00Z', ...p });
const BOOK = { id: 3, title: '정보처리기사', author: '', coverUrl: null, isbn13: null, totalSeconds: 0 };
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

function setup(o: { noteId?: number | null; api?: Partial<NoteApi>; shelf?: () => Promise<{ books: (typeof BOOK)[] }>; kv?: ReturnType<typeof memoryKV> } = {}) {
  const kv = o.kv ?? memoryKV();
  const calls: [string, ...unknown[]][] = [];
  const base: NoteApi & { list: (b: number) => Promise<{ notes: [] }> } = {
    create: async (b) => view({ id: 80, title: b.title || null, body: b.body, revision: 0 }),
    update: async (id, b) => view({ id, title: b.title || null, body: b.body, revision: b.revision + 1 }),
    remove: async () => ({}),
    get: async (id) => view({ id }),
    list: async () => ({ notes: [] }),
  };
  const api = Object.fromEntries(
    Object.entries({ ...base, ...o.api }).map(([k, f]) => [k, async (...a: unknown[]) => (calls.push([k, ...a]), (f as (...x: unknown[]) => Promise<unknown>)(...a))]),
  ) as unknown as typeof base;
  const loads: [number, string, string][] = [];
  const appends: string[] = [];
  const editor = { load: (k: number, t: string, b: string) => void loads.push([k, t, b]), append: (t: string) => void appends.push(t), blur: () => undefined };
  const timers: { fn: () => void; ms: number; off: boolean }[] = [];
  const asks: StudyNoteView[] = [];
  let answer: 'both' | 'mine' | 'theirs' = 'mine';
  let heard: string | null = null; // 듣는 중이면 commitNow가 이 말을 넣는다
  let ui: Partial<NoteUi> = {};
  const ns = studyNoteSync({ kv, userId: 1, bookId: 3, api });
  const ctl = noteScreen({
    bookId: 3,
    noteId: o.noteId ?? null,
    ns,
    api,
    shelf: o.shelf ?? (async () => ({ books: [BOOK] })),
    editor: () => editor,
    commitNow: () => {
      if (heard !== null) ctl.spoken(heard);
      heard = null;
    },
    ask: async (server) => (asks.push(server), answer),
    ui: (patch) => void (ui = { ...ui, ...patch }),
    schedule: (fn, ms) => {
      const t = { fn, ms, off: false };
      timers.push(t);
      return () => void (t.off = true);
    },
    lockAckMs: 300,
  });
  const fire = (ms: number) => {
    for (const t of timers.filter((x) => x.ms === ms && !x.off)) {
      t.off = true;
      t.fn();
    }
  };
  const pending = (ms: number) => timers.filter((t) => t.ms === ms && !t.off).length;
  const lastKey = () => loads[loads.length - 1][0];
  return {
    kv, calls, ctl, loads, appends, asks, fire, pending, lastKey,
    ui: () => ui,
    hear: (t: string) => void (heard = t),
    answer: (a: typeof answer) => void (answer = a),
    sent: (k: string) => calls.filter(([n]) => n === k),
  };
}
const opened = async (s: ReturnType<typeof setup>) => {
  await s.ctl.mount();
  s.ctl.ready();
  await flush();
};

test('필기 REQ-06 · 떠날 때 듣던 말을 먼저 넣고 저장한다 — 편집기가 답하지 않아도 들은 말이 서버로 간다', async () => {
  const a = setup();
  await opened(a);
  a.ctl.change(a.lastKey(), '', '앞');
  a.hear('들은 말');
  a.ctl.leave();
  await noteLeaving.wait();
  expect(a.sent('create')).toEqual([['create', { bookId: 3, title: '', body: '앞\n\n들은 말' }]]);

  const b = setup({ noteId: 70 });
  await opened(b);
  b.hear('들은 말');
  b.ctl.leave();
  await noteLeaving.wait();
  expect(b.sent('update')).toEqual([['update', 70, { title: '', body: '서버 글\n\n들은 말', revision: 1, imageAware: true }]]);
});

test('필기 REQ-06 · 백그라운드로 갈 때도 들은 말을 먼저 넣고 저장한다', async () => {
  const s = setup();
  await opened(s);
  s.hear('들은 말');
  s.ctl.appState('background');
  await flush();
  expect(s.sent('create')).toEqual([['create', { bookId: 3, title: '', body: '들은 말' }]]);
  s.ctl.appState('inactive');
  s.ctl.appState('active'); // 저장됐으니 다시 보내지 않는다
  await flush();
  expect(s.sent('create')).toHaveLength(1);
});

test('필기 REQ-11 · 들은 말은 편집기 답 없이 칸에 먼저 쓰고(spokenMarkdown) 편집기에도 같은 말을 보낸다', async () => {
  const s = setup({ noteId: 70 });
  await opened(s);
  s.ctl.spoken('  # 가 & 나 ');
  await flush();
  expect(JSON.parse(s.kv.map.get('note:1:70')!)).toMatchObject({ body: spokenMarkdown('서버 글', '# 가 & 나'), dirty: true });
  expect(s.appends).toEqual(['# 가 & 나']);
  expect(s.ui().state).toEqual({ kind: 'dirty' });
  expect(s.pending(1500)).toBe(1);
  expect(s.sent('update')).toEqual([]); // 1.5초 뒤에 보낸다
  s.fire(1500);
  await flush();
  expect(s.sent('update')).toHaveLength(1);
});

test('필기 REQ-04 · 편집기가 같은 글을 다시 알리면 dirty · 저장 예약이 생기지 않는다', async () => {
  const s = setup({ noteId: 70 });
  await opened(s);
  s.ctl.change(s.lastKey(), '', '서버 글'); // 잠금 · 풀기나 들은 말 반영이 같은 글을 다시 알린다
  await flush();
  expect(s.ui().state).toEqual({ kind: 'idle' });
  expect(s.pending(1500)).toBe(0);
  expect(JSON.parse(s.kv.map.get('note:1:70')!).dirty).toBe(false);
  s.ctl.change(s.lastKey(), '', '서버 글!'); // 대조군
  expect(s.ui().state).toEqual({ kind: 'dirty' });
  expect(s.pending(1500)).toBe(1);
});

test('필기 REQ-03 · 장을 바꿀 때 잠금 확인 전에 닿은 글자도 앞 장으로 보낸 뒤 바꾼다', async () => {
  const s = setup({ noteId: 70 });
  await opened(s);
  const k1 = s.lastKey();
  const switching = s.ctl.open('new');
  await flush();
  expect(s.ui().locked).toBe(true);
  expect(s.sent('update')).toEqual([]); // 잠금 확인을 기다린다
  s.ctl.change(k1, '', '서버 글 막 친 글자'); // 잠기기 직전에 친 글자 — 확인보다 먼저 닿는다
  s.ctl.locked();
  await switching;
  expect(s.sent('update')).toEqual([['update', 70, { title: '', body: '서버 글 막 친 글자', revision: 1, imageAware: true }]]);
  expect(s.loads[s.loads.length - 1]).toEqual([k1 + 1, '', '']);
  expect(s.ui().locked).toBe(false);
  expect('localId' in s.ui().page!).toBe(true);
});

test('필기 REQ-03 · 잠금 확인이 lockAckMs 안에 안 오면 그대로 바꾼다', async () => {
  const s = setup({ noteId: 70 });
  await opened(s);
  const switching = s.ctl.open('new');
  await flush();
  expect(s.loads).toHaveLength(1);
  s.fire(300);
  await switching;
  expect(s.loads).toHaveLength(2);
  expect(s.ui().locked).toBe(false);
});

test('필기 REQ-03 · 앞 장의 늦은 onChange(옛 key)는 새 장에 섞이지 않는다', async () => {
  const s = setup({ noteId: 70 });
  await opened(s);
  const k1 = s.lastKey();
  const switching = s.ctl.open('new');
  await flush();
  s.ctl.locked();
  await switching;
  s.ctl.change(k1, '', '앞 장 늦은 글자');
  await flush();
  expect([...s.kv.map.keys()].filter((k) => k.startsWith('note:1:new:'))).toEqual([]);
  expect(s.pending(1500)).toBe(0);
});

test('필기 REQ-03 · 저장이 충돌이면 장을 바꾸지 않고 창은 한 번만 묻는다', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let gets = 0;
  const s = setup({
    noteId: 70,
    api: {
      update: async () => Promise.reject(new ApiError(409, '판')),
      // 첫 get = 열기 · 둘째 = 충돌 창(풀어 줄 때까지 창이 떠 있다)
      get: async (id) => (++gets > 1 && (await gate), view({ id, body: gets > 1 ? '그쪽 판' : '서버 글', revision: gets > 1 ? 5 : 1 })),
    },
  });
  await opened(s);
  s.ctl.change(s.lastKey(), '', '내 글');
  const switching = s.ctl.open({ id: 71 });
  await flush();
  s.ctl.locked();
  await switching;
  void s.ctl.saveNow(); // 창이 떠 있는 사이 또 저장해도 다시 묻지 않는다
  await flush();
  expect(s.loads).toHaveLength(1); // 장을 바꾸지 않았다
  expect(s.ui().locked).toBe(true); // 창이 떠 있는 동안 잠금
  release();
  await flush();
  expect(s.asks).toHaveLength(1);
  expect(s.sent('get').map(([, id]) => id)).toEqual([70, 70]); // 열기 · 충돌 창 — 71은 열지 않았다
});

test('필기 REQ-08 · 429 · 「서재에서 뺀 책」이면 떠날 때 · 백그라운드에도 다시 보내지 않는다(칸은 남는다)', async () => {
  const a = setup({ api: { create: async () => Promise.reject(new ApiError(429, '필기를 너무 자주 만들었습니다')) } });
  await opened(a);
  a.ctl.change(a.lastKey(), '', '글');
  a.fire(1500);
  await flush();
  expect(a.ui().state).toEqual({ kind: 'invalid', permanent: true, message: '필기를 너무 자주 만들었습니다' });
  a.ctl.appState('background');
  a.ctl.leave();
  await noteLeaving.wait();
  await flush();
  expect(a.sent('create')).toHaveLength(1);
  expect([...a.kv.map.keys()].filter((k) => k.startsWith('note:1:new:'))).toHaveLength(1);

  const b = setup({ shelf: async () => ({ books: [] }) }); // 서재에서 뺀 책
  await opened(b);
  expect(b.ui().state).toEqual({ kind: 'invalid', permanent: true, message: BOOK_GONE });
  expect(b.ui().locked).toBe(true);
  b.ctl.change(b.lastKey(), '', '글');
  b.ctl.appState('background');
  b.ctl.leave();
  await noteLeaving.wait();
  expect(b.sent('create')).toEqual([]);
});

test('필기 REQ-02 · 준비 전엔 load를 부르지 않고 준비되면 최신 글로 싣는다 · 준비가 다시 오면 들은 말까지 든 최신 글로 다시 싣는다', async () => {
  const s = setup({ noteId: 70 });
  await s.ctl.mount();
  expect(s.loads).toEqual([]);
  s.ctl.ready();
  expect(s.loads).toEqual([[1, '', '서버 글']]);
  s.ctl.spoken('들은 말');
  s.ctl.ready(); // 웹뷰가 죽었다 다시 떴다
  expect(s.loads[1]).toEqual([2, '', '서버 글\n\n들은 말']);

  const early = setup(); // 준비가 열기보다 먼저 와도 열기가 끝나면 싣는다
  early.ctl.ready();
  expect(early.loads).toEqual([]);
  await early.ctl.mount();
  expect(early.loads).toEqual([[1, '', '']]);
});

test('필기 REQ-02 · ?note= 열기: 연결 실패면 기기 칸으로 · 404면 안내 + 새 장', async () => {
  const kv = memoryKV();
  kv.map.set('note:1:70', JSON.stringify({ title: '기기 제목', body: '기기 글', focus: null, base: 2, dirty: true }));
  const off = setup({ noteId: 70, kv, api: { get: async () => Promise.reject(new NetworkError()) } });
  await opened(off);
  expect(off.loads).toEqual([[1, '기기 제목', '기기 글']]);
  expect(off.ui().notice).toBe(OFFLINE);
  expect(off.ui().page).toEqual({ id: 70 });
  expect(off.ui().state).toEqual({ kind: 'dirty' }); // 곧 보낸다
  expect(off.pending(1500)).toBe(1);

  const none = setup({ noteId: 71, api: { get: async () => Promise.reject(new NetworkError()) } });
  await opened(none);
  expect(none.ui().notice).toBe(LOAD_FAIL);
  expect('localId' in none.ui().page!).toBe(true);

  const gone = setup({ noteId: 70, kv, api: { get: async () => Promise.reject(new ApiError(404, '없음')) } });
  await opened(gone);
  expect(gone.ui().notice).toBe(NOTE_GONE);
  expect('localId' in gone.ui().page!).toBe(true);
  expect(gone.loads).toEqual([[1, '', '']]);
  expect(kv.map.has('note:1:70')).toBe(false); // 지워진 장의 칸은 버린다
});
