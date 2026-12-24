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
import { LOAD_FAIL, NOTE_GONE, NOTE_GONE_KEPT, noteScreen, type NoteUi } from './noteScreen';
import { BOOK_GONE, BOTH_KEPT, type NoteApi, noteLeaving, OFFLINE, studyNoteSync } from './studyNoteSync';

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

  // 지워진 장: 이 기기에서 못 보낸 글이 있으면 새 장으로 옮겨 연다(리뷰 PR 1525 — 갱신 404의 recreate와 같은 규율) · 없으면 빈 새 장
  const gone = setup({ noteId: 70, kv, api: { get: async () => Promise.reject(new ApiError(404, '없음')) } });
  await opened(gone);
  expect(gone.ui().notice).toBe(NOTE_GONE_KEPT);
  expect('localId' in gone.ui().page!).toBe(true);
  expect(gone.loads).toEqual([[1, '기기 제목', '기기 글']]);
  expect(kv.map.has('note:1:70')).toBe(false);
  expect(newSlots(kv).map((k) => JSON.parse(kv.map.get(k)!))).toMatchObject([{ title: '기기 제목', body: '기기 글', dirty: true }]);
  expect(gone.pending(1500)).toBe(1);

  const clean = memoryKV();
  clean.map.set('note:1:70', JSON.stringify({ title: '', body: '보낸 글', focus: null, base: 2, dirty: false }));
  const gone2 = setup({ noteId: 70, kv: clean, api: { get: async () => Promise.reject(new ApiError(404, '없음')) } });
  await opened(gone2);
  expect(gone2.ui().notice).toBe(NOTE_GONE);
  expect(gone2.loads).toEqual([[1, '', '']]);
  expect(clean.map.size).toBe(0);
});

const newSlots = (kv: ReturnType<typeof memoryKV>) => [...kv.map.keys()].filter((k) => k.startsWith('note:1:new:'));

// ── 리뷰 PR 1525 반영 ──

test.each(['mine', 'both'] as const)('필기 REQ-08 · 충돌 창에서 %s를 고른 사이 그 장이 지워지면(갱신 404) 내 글로 새 장을 만들고 이어 친 글도 새 장 칸에 쓴다', async (which) => {
  let ups = 0;
  const s = setup({
    noteId: 70,
    api: {
      update: async () => Promise.reject(new ApiError(++ups === 1 ? 409 : 404, '판')),
      get: async (id) => view({ id, body: ups > 0 ? '그쪽 판' : '서버 글', revision: ups > 0 ? 5 : 1 }),
    },
  });
  s.answer(which);
  await opened(s);
  s.ctl.change(s.lastKey(), '', '내 글');
  s.fire(1500);
  await flush();
  expect(s.asks).toHaveLength(1);
  expect(s.kv.map.has('note:1:70')).toBe(false);
  // 다시 치기 전에 — 저장 층의 새 장 칸만으로 상태 · 예약이 서야 한다(재리뷰 m2: 다시 치면 error가 dirty로 덮여 이 가지가 안 잠겼다)
  expect(s.ui().state).toEqual({ kind: 'dirty' });
  expect(s.ui().status?.tone).not.toBe('error');
  expect(s.pending(1500)).toBe(1);
  expect(s.ui().notice).toBe(which === 'both' ? BOTH_KEPT : null); // 사본은 만들었다
  expect(newSlots(s.kv).map((k) => JSON.parse(s.kv.map.get(k)!).body)).toEqual(['내 글']);
  s.ctl.change(s.lastKey(), '', '내 글 더');
  await flush();
  expect(newSlots(s.kv).map((k) => JSON.parse(s.kv.map.get(k)!).body)).toEqual(['내 글 더']);
  s.fire(1500);
  await flush();
  expect(s.sent('create').map(([, b]) => (b as { body: string }).body)).toEqual(which === 'both' ? ['그쪽 판', '내 글 더'] : ['내 글 더']);
});

test('필기 REQ-11 · 들은 말 잘림 안내는 편집기 메아리에 지워지지 않고 다음 실제 편집에 걷힌다', async () => {
  const s = setup({ noteId: 70 });
  await opened(s);
  const body = 'ㄱ'.repeat(7990);
  expect(s.ctl.change(s.lastKey(), '', body)).toBe('edit');
  s.ctl.spoken('가나다라마바사아자차카');
  expect(s.ui().notice).toMatch(/넣지 못했어요/);
  expect(s.ctl.change(s.lastKey(), '', spokenMarkdown(body, s.appends[0]))).toBe('echo'); // append의 메아리
  expect(s.ui().notice).toMatch(/넣지 못했어요/);
  expect(s.ctl.change(s.lastKey(), '', 'ㄱ')).toBe('edit');
  expect(s.ui().notice).toBeNull();
});

/** 그 칸 읽기를 붙잡는 kv — arm() 뒤 첫 읽기가 release()까지 선다 */
function gatedKV(slot: string) {
  const kv = memoryKV();
  let armed = false;
  let release!: () => void;
  const get = kv.getItem;
  kv.getItem = async (k) => {
    if (armed && k === slot) {
      armed = false;
      await new Promise<void>((r) => (release = r));
    }
    return get(k);
  };
  return { kv, arm: () => void (armed = true), release: () => release() };
}

test('필기 REQ-03 · 듣는 중 장을 바꾸면 들은 말은 앞 장에 넣어 보낸 뒤 바꾼다', async () => {
  const s = setup({ noteId: 70 });
  await opened(s);
  s.hear('들은 말');
  const sw = s.ctl.open({ id: 71 });
  await flush();
  s.ctl.locked();
  await sw;
  expect(s.sent('update')).toEqual([['update', 70, { title: '', body: '서버 글\n\n들은 말', revision: 1, imageAware: true }]]);
  expect(JSON.parse(s.kv.map.get('note:1:71')!)).toMatchObject({ body: '서버 글', dirty: false });
});

test('필기 REQ-03 · 장을 싣는 사이 온 onChange는 새 장 칸에 쓰지 않고, 들은 말은 실은 뒤 새 장 끝에 넣는다', async () => {
  const g = gatedKV('note:1:71');
  const s = setup({ noteId: 70, kv: g.kv });
  await opened(s);
  const k1 = s.lastKey();
  g.arm();
  const sw = s.ctl.open({ id: 71 });
  await flush();
  s.ctl.locked();
  await flush(); // 71 칸 읽기에서 선다
  expect(s.ctl.change(k1, '', '앞 장 글 새로')).toBe('echo');
  s.ctl.spoken('늦은 말');
  g.release();
  await sw;
  await flush();
  expect([...s.kv.map.values()].some((v) => v.includes('앞 장 글 새로'))).toBe(false);
  expect(s.loads[s.loads.length - 1]).toEqual([k1 + 1, '', '서버 글']);
  expect(JSON.parse(s.kv.map.get('note:1:71')!)).toMatchObject({ body: '서버 글\n\n늦은 말', dirty: true });
  expect(s.appends).toEqual(['늦은 말']);
});

test('필기 REQ-03 · 저장이 겹쳐 충돌이 두 번 와도 창은 한 번만 묻는다', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let gets = 0;
  const s = setup({
    noteId: 70,
    api: {
      update: async () => Promise.reject(new ApiError(409, '판')),
      get: async (id) => (++gets > 1 && (await gate), view({ id, revision: 5 })),
    },
  });
  await opened(s);
  s.ctl.change(s.lastKey(), '', '내 글');
  s.fire(1500); // 저장 1
  void s.ctl.saveNow(); // 저장 중 또 — 줄에 선다
  await flush();
  release();
  await flush();
  expect(s.asks).toHaveLength(1);
});

test('필기 REQ-08 · 충돌 세 선택이 판을 맞춘다 — 이 기기 것 = 그쪽 판으로 다시 보냄 · 그쪽 = 그쪽 판을 칸에 · 둘 다 = 사본 먼저', async () => {
  const run = async (which: 'mine' | 'theirs' | 'both') => {
    let ups = 0;
    const s = setup({
      noteId: 70,
      api: {
        update: async (id, b) => (++ups === 1 ? Promise.reject(new ApiError(409, '판')) : view({ id, body: b.body, revision: b.revision + 1 })),
        get: async (id) => view({ id, body: ups > 0 ? '그쪽 판' : '서버 글', revision: ups > 0 ? 5 : 1 }),
      },
    });
    s.answer(which);
    await opened(s);
    s.ctl.change(s.lastKey(), '', '내 글');
    s.fire(1500);
    await flush();
    return s;
  };
  const mine = await run('mine');
  expect(mine.sent('update')[1]).toEqual(['update', 70, { title: '', body: '내 글', revision: 5, imageAware: true }]);

  const theirs = await run('theirs');
  expect(theirs.loads[theirs.loads.length - 1].slice(1)).toEqual(['', '그쪽 판']);
  expect(JSON.parse(theirs.kv.map.get('note:1:70')!)).toMatchObject({ body: '그쪽 판', base: 5, dirty: false });
  expect(theirs.sent('update')).toHaveLength(1);

  const both = await run('both');
  const order = both.calls.filter(([n]) => n === 'create' || n === 'update').map(([n, ...a]) => (n === 'create' ? 'create' : `update@${(a[1] as { revision: number }).revision}`));
  expect(order).toEqual(['update@1', 'create', 'update@5']);
});

test('필기 REQ-08 · 다시 충돌하면 상태 줄이 「다시 고르기」를 주고, 누르면 창을 다시 연다', async () => {
  const s = setup({ noteId: 70, api: { update: async () => Promise.reject(new ApiError(409, '판')), get: async (id) => view({ id, revision: 5 }) } });
  await opened(s);
  s.ctl.rechoose(); // 충돌이 아니면 아무것도 묻지 않는다
  await flush();
  expect(s.asks).toHaveLength(0);
  s.ctl.change(s.lastKey(), '', '내 글');
  s.fire(1500);
  await flush();
  expect(s.asks).toHaveLength(1);
  expect(s.ui().state?.kind).toBe('conflict');
  expect(s.ui().status).toMatchObject({ retry: true });
  expect(s.ui().locked).toBe(false);
  // 저절로 다시 묻지 않는다 — 자동저장 · 백그라운드 · 장 바꾸기의 저장은 충돌 상태를 건드리지 않는다(재리뷰 회귀 P1 · P3)
  s.ctl.change(s.lastKey(), '', '내 글 더');
  s.fire(1500);
  await s.ctl.saveNow();
  s.ctl.appState('background');
  await flush();
  expect(s.asks).toHaveLength(1);
  s.ctl.rechoose(); // 「다시 고르기」 단추만
  await flush();
  expect(s.asks).toHaveLength(2);
});

test('필기 REQ-08 · 충돌 상태에서 다른 장을 열면 앞 장 창을 띄우지 않고, 앞 장 칸은 dirty로 남는다(재리뷰 회귀 P1)', async () => {
  const s = setup({
    noteId: 70,
    api: {
      update: async (id, b) => (id === 70 ? Promise.reject(new ApiError(409, '판')) : view({ id, body: b.body, revision: b.revision + 1 })),
      get: async (id) => view({ id, body: id === 71 ? '71 글' : '서버 글', revision: 5 }),
    },
  });
  await opened(s);
  s.ctl.change(s.lastKey(), '', '내 글');
  s.fire(1500);
  await flush();
  expect(s.ui().state?.kind).toBe('conflict');
  const sw = s.ctl.open({ id: 71 });
  await flush();
  s.ctl.locked();
  await sw;
  await flush();
  expect(s.asks).toHaveLength(1);
  expect(s.ui().page).toEqual({ id: 71 });
  expect(s.loads[s.loads.length - 1].slice(1)).toEqual(['', '71 글']);
  expect(JSON.parse(s.kv.map.get('note:1:70')!)).toMatchObject({ body: '내 글', dirty: true });
});

test('필기 REQ-07 · 지우기 409 뒤 그쪽 판을 받는 사이 친 글이 있어도 덮지 않고 세 선택을 묻는다(재리뷰 P4)', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let gets = 0;
  const s = setup({
    noteId: 70,
    api: {
      remove: async () => Promise.reject(new ApiError(409, '판')),
      get: async (id) => (++gets === 2 && (await gate), view({ id, body: gets > 1 ? '웹 판' : '서버 글', revision: gets > 1 ? 5 : 1 })),
    },
  });
  await opened(s);
  s.ctl.change(s.lastKey(), '', '');
  s.fire(1500);
  await flush(); // 둘째 get에서 선다
  expect(gets).toBe(2);
  expect(s.ctl.change(s.lastKey(), '', '409 뒤 친 글')).toBe('edit');
  release();
  await flush();
  expect(s.asks).toHaveLength(1);
  expect(s.sent('update')).toEqual([['update', 70, { title: '', body: '409 뒤 친 글', revision: 5, imageAware: true }]]);
});

test('필기 REQ-07 · 지우기가 가는 사이 친 글이 있으면 409에 그쪽 판으로 덮지 않고 세 선택을 묻는다', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let gets = 0;
  const s = setup({
    noteId: 70,
    api: {
      remove: async () => (await gate, Promise.reject(new ApiError(409, '판'))),
      get: async (id) => view({ id, body: ++gets > 1 ? '웹 판' : '서버 글', revision: gets > 1 ? 5 : 1 }),
    },
  });
  await opened(s);
  s.ctl.change(s.lastKey(), '', '');
  s.fire(1500);
  await flush();
  expect(s.sent('remove')).toHaveLength(1);
  s.ctl.change(s.lastKey(), '', '지운 뒤 새로 친 글');
  release();
  await flush();
  expect(s.asks).toHaveLength(1);
  expect(s.sent('update')).toEqual([['update', 70, { title: '', body: '지운 뒤 새로 친 글', revision: 5, imageAware: true }]]);
});

test('필기 REQ-08 · 갱신 404 뒤 새 장 저장이 바로 1.5초 예약된다', async () => {
  const s = setup({ noteId: 70, api: { update: async () => Promise.reject(new ApiError(404, '없음')) } });
  await opened(s);
  s.ctl.change(s.lastKey(), '', '내 글');
  s.fire(1500);
  await flush();
  expect(s.pending(1500)).toBe(1);
  s.fire(1500);
  await flush();
  expect(s.sent('create')).toEqual([['create', { bookId: 3, title: '', body: '내 글' }]]);
});

test('필기 REQ-08 · 만들기 404(서재에서 뺀 책)면 편집기를 잠근다', async () => {
  const s = setup({ api: { create: async () => Promise.reject(new ApiError(404, '없음')) } });
  await opened(s);
  s.ctl.change(s.lastKey(), '', '글');
  s.fire(1500);
  await flush();
  expect(s.ui().state).toEqual({ kind: 'invalid', permanent: true, message: BOOK_GONE });
  expect(s.ui().locked).toBe(true);
});

test('필기 REQ-07 · 장을 비워 지우면 이어 쓰기 칩 목록에서도 뺀다', async () => {
  const row = { id: 70, title: null, chars: 4, preview: '서버 글', updatedAt: '2026-12-21T05:00:00Z' };
  const s = setup({ noteId: 70, api: { list: async () => ({ notes: [row] }) } as Partial<NoteApi> });
  await opened(s);
  expect(s.ui().rows).toHaveLength(1);
  s.ctl.change(s.lastKey(), '', '');
  s.fire(1500);
  await flush();
  expect(s.ui().rows).toEqual([]);
  expect(s.ui().chips).toBe(false);
});

test('필기 REQ-06 · 다음 필기 화면은 앞 화면의 떠날 때 저장 뒤에 열고, 5초가 넘으면 기다리지 않는다', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const a = setup({ api: { create: async (b) => (await gate, view({ id: 80, body: b.body, revision: 0 })) } });
  await opened(a);
  a.ctl.change(a.lastKey(), '', '앞 화면 글');
  a.ctl.leave();
  const b = setup({ kv: a.kv });
  const m = b.ctl.mount();
  await flush();
  expect(b.sent('list')).toHaveLength(0);
  release();
  await m;
  expect(b.sent('list')).toHaveLength(1);

  let unhang!: () => void;
  const c = setup({ api: { create: async () => new Promise<StudyNoteView>((r) => (unhang = () => r(view({ id: 81, revision: 0 })))) } }); // 걸린 저장
  await opened(c);
  c.ctl.change(c.lastKey(), '', '걸린 글');
  c.ctl.leave();
  const d = setup();
  const m2 = d.ctl.mount();
  await flush();
  expect(d.sent('list')).toHaveLength(0);
  d.fire(5000);
  await m2;
  expect(d.sent('list')).toHaveLength(1);
  unhang(); // 뒤 시험의 noteLeaving을 비운다
  await noteLeaving.wait();
});

test('필기 REQ-06 · 앞 화면의 새 장 만들기가 5초 넘게 걸려도 다음 화면은 그 새 장 칸을 집지 않는다 — 같은 글이 두 장이 되지 않는다(재리뷰 P5)', async () => {
  let unhang!: () => void;
  let n = 80;
  const make = (b: { title: string; body: string }) => view({ id: ++n, title: b.title || null, body: b.body, revision: 0 });
  const a = setup({ api: { create: async (b) => new Promise<StudyNoteView>((r) => (unhang = () => r(make(b)))) } });
  await opened(a);
  a.ctl.change(a.lastKey(), '', '앞 화면 글');
  a.ctl.leave();
  await flush();
  const b = setup({ kv: a.kv, api: { create: async (x) => make(x) } });
  const m = b.ctl.mount();
  await flush();
  b.fire(5000);
  await m;
  b.ctl.ready();
  await flush();
  expect(b.loads).toEqual([[1, '', '']]); // 걸린 새 장 칸은 앞 화면 몫
  b.fire(1500);
  unhang();
  await noteLeaving.wait();
  await flush();
  expect([...a.sent('create'), ...b.sent('create')]).toHaveLength(1);
  b.ctl.change(b.lastKey(), '', '새 글'); // 다음 화면의 새 장은 따로 만든다
  b.fire(1500);
  await flush();
  expect(b.sent('create').map(([, x]) => (x as { body: string }).body)).toEqual(['새 글']);
});
