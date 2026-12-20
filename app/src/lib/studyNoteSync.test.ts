// 공부 필기 저장 층(설계 2026-12-21 §5.5) — 가짜 kv(Map) · 가짜 api. 갈래 표(§5.5 save())가 기준이다.
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

import { ApiError, NetworkError } from '../api/client';
import type { StudyNoteView } from '../api/types';
import type { KV } from './draftSync';
import {
  afterSave,
  BOOK_GONE,
  chipsOn,
  CONFLICT_RETRY,
  keepNoteConflict,
  newNoteSlotKey,
  type NoteApi,
  noteStatus,
  notePut,
  OFFLINE,
  pendingNewNote,
  SAVE_FAIL,
  spokenPiece,
  studyNoteSync,
} from './studyNoteSync';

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

const view = (p: Partial<StudyNoteView> = {}): StudyNoteView => ({ id: 70, bookId: 3, title: null, body: '서버 본문', revision: 1, updatedAt: '2026-12-21T05:00:00Z', ...p });

type Call = [string, ...unknown[]];
function fakeApi(over: Partial<NoteApi> = {}) {
  const calls: Call[] = [];
  let rev = 1;
  const api: NoteApi = {
    create: async (b) => {
      calls.push(['create', b]);
      return view({ id: 70, title: b.title || null, body: b.body.trim(), revision: 0 });
    },
    update: async (id, b) => {
      calls.push(['update', id, b]);
      rev = b.revision + 1;
      return view({ id, title: b.title || null, body: b.body.trim(), revision: rev });
    },
    remove: async (id, revision) => {
      calls.push(['remove', id, revision]);
      return { deleted: true };
    },
    get: async (id) => {
      calls.push(['get', id]);
      return view({ id, body: '그쪽 판', revision: 9 });
    },
    ...over,
  };
  for (const k of Object.keys(over) as (keyof NoteApi)[]) {
    const f = over[k] as (...a: unknown[]) => Promise<unknown>;
    (api as unknown as Record<string, unknown>)[k] = async (...a: unknown[]) => {
      calls.push([k, ...a]);
      return f(...a);
    };
  }
  return { api, calls };
}

const setup = (over: Partial<NoteApi> = {}, kv = memoryKV(), bookId = 3) => {
  const { api, calls } = fakeApi(over);
  let t = 1_000;
  const ns = studyNoteSync({ kv, userId: 1, bookId, api, now: () => (t += 1) });
  return { kv, api, calls, ns };
};
const slots = (kv: { map: Map<string, string> }) => Object.fromEntries([...kv.map].map(([k, v]) => [k, JSON.parse(v)]));
const newKeys = (kv: { map: Map<string, string> }) => [...kv.map.keys()].filter((k) => k.startsWith('note:1:new:'));

test('필기 REQ-02 · 그 책의 남은 새 장 칸 중 가장 최근을 고른다 — 다른 책 · 다른 사람 · dirty 아닌 칸은 고르지 않는다', async () => {
  const kv = memoryKV();
  const put = (k: string, s: object) => kv.map.set(k, JSON.stringify(s));
  put(newNoteSlotKey(1, 'old'), { bookId: 3, title: '', body: '옛', dirty: true, at: 10 });
  put(newNoteSlotKey(1, 'new'), { bookId: 3, title: '', body: '새', dirty: true, at: 20 });
  put(newNoteSlotKey(1, 'other'), { bookId: 4, title: '', body: '다른 책', dirty: true, at: 30 });
  put(newNoteSlotKey(1, 'clean'), { bookId: 3, title: '', body: '깨끗', dirty: false, at: 40 });
  put(newNoteSlotKey(2, 'someone'), { bookId: 3, title: '', body: '남', dirty: true, at: 50 });
  put('margin:1:new:m', { bookId: 3, quote: null, text: '쪽지', dirty: true });
  expect(await pendingNewNote(kv, 1, 3)).toEqual({ localId: 'new', slot: { bookId: 3, title: '', body: '새', dirty: true, at: 20 } });
  expect(await pendingNewNote(kv, 1, 5)).toBeNull();
});

test('필기 REQ-02 · 새 장 열기는 그 책의 남은 새 장 칸을 먼저 열고(글을 돌려준다), 없으면 빈 새 장 — 새 장 칸이 둘 생기지 않는다', async () => {
  const kv = memoryKV();
  kv.map.set(newNoteSlotKey(1, 'left'), JSON.stringify({ bookId: 3, title: '남은 제목', body: '남은 글', dirty: true, at: 5 }));
  const { ns } = setup({}, kv);
  expect(await ns.start('new')).toEqual({ title: '남은 제목', body: '남은 글', dirty: true });
  expect(ns.page()).toEqual({ localId: 'left' });
  await ns.edit('남은 제목', '남은 글 더');
  expect(newKeys(kv)).toEqual([newNoteSlotKey(1, 'left')]);

  const other = setup({}, memoryKV(), 3);
  expect(await other.ns.start('new')).toEqual({ title: '', body: '', dirty: false });
  expect(newKeys(other.kv)).toEqual([]); // 칸은 첫 edit 때 만든다
  await other.ns.edit('', '가');
  await other.ns.edit('', '가나');
  expect(newKeys(other.kv)).toHaveLength(1);
  expect(slots(other.kv)[newKeys(other.kv)[0]]).toMatchObject({ bookId: 3, title: '', body: '가나', dirty: true });
});

test('필기 REQ-07 · 본문이 빈 새 장은 보내지 않고 칸을 지운다(제목만 있어도)', async () => {
  const { kv, calls, ns } = setup();
  await ns.start('new');
  await ns.edit('제목만', ' \n ');
  expect(await ns.save()).toEqual({ kind: 'skip' });
  expect(calls).toEqual([]);
  expect(kv.map.size).toBe(0);
});

test('필기 REQ-07 · 빈 새 장 칸을 지우는 저장과 그 사이 친 첫 글자가 엇갈려도 글자가 칸에 남는다(리뷰 PR 1525)', async () => {
  const kv = memoryKV();
  const { ns } = setup({}, kv);
  await ns.start('new');
  await ns.edit('제목', '');
  let release!: () => void;
  let armed = true;
  const get = kv.getItem;
  kv.getItem = async (k) => {
    if (armed && k.startsWith('note:1:new:')) {
      armed = false;
      await new Promise<void>((r) => (release = r));
    }
    return get(k);
  };
  const saving = ns.save(); // 칸 읽기에서 선다
  await new Promise((r) => setTimeout(r, 0));
  void ns.edit('제목', '가'); // 읽는 사이 친 첫 글자
  release();
  expect(await saving).toEqual({ kind: 'skip' });
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); // 줄에 선 쓰기가 끝나게(다시 쓰지 않는다 — 덮으면 엇갈림이 가려진다)
  expect(newKeys(kv).map((k) => slots(kv)[k])).toMatchObject([{ title: '제목', body: '가', dirty: true }]);
});

test('필기 REQ-06 · 새 장 첫 저장 = 만들기 → id 칸(판 = 응답 판) · 새 장 칸 지움 · 다음 편집은 id 칸으로', async () => {
  const { kv, calls, ns } = setup();
  await ns.start('new');
  await ns.edit('제목', '첫 글');
  const r = await ns.save();
  expect(r).toMatchObject({ kind: 'ok', page: { id: 70 } });
  expect(calls).toEqual([['create', { bookId: 3, title: '제목', body: '첫 글' }]]);
  expect(newKeys(kv)).toEqual([]);
  expect(slots(kv)['note:1:70']).toEqual({ title: '제목', body: '첫 글', focus: null, base: 0, dirty: false });
  expect(ns.page()).toEqual({ id: 70 });
  await ns.edit('제목', '첫 글 더');
  expect(slots(kv)['note:1:70']).toMatchObject({ body: '첫 글 더', dirty: true });
  await ns.save();
  expect(calls[1]).toEqual(['update', 70, { title: '제목', body: '첫 글 더', revision: 0, imageAware: true }]);
});

test('필기 REQ-06 · 만드는 사이 더 쓴 글은 id 칸에 dirty로 남는다', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const { kv, ns } = setup({
    create: async (b) => {
      await gate;
      return view({ id: 70, body: b.body, revision: 0 });
    },
  });
  await ns.start('new');
  await ns.edit('', '첫 글');
  const saving = ns.save();
  await new Promise((r) => setTimeout(r, 0));
  await ns.edit('', '첫 글 그리고 더');
  release();
  await saving;
  expect(slots(kv)['note:1:70']).toMatchObject({ body: '첫 글 그리고 더', base: 0, dirty: true });
  expect(newKeys(kv)).toEqual([]);
});

test('필기 REQ-06 · 저장은 한 번에 하나 — 도는 중에 부르면 끝난 뒤 한 번 더 돈다', async () => {
  let inFlight = 0;
  let most = 0;
  const { kv, calls, ns } = setup({
    update: async (id, b) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return view({ id, body: b.body, revision: b.revision + 1 });
    },
  });
  kv.map.set('note:1:70', JSON.stringify({ title: '', body: '하나', focus: null, base: 1, dirty: true }));
  await ns.start({ id: 70 });
  const a = ns.save();
  while (inFlight === 0) await new Promise((r) => setTimeout(r, 0)); // 첫 저장이 보내는 중일 때 더 쓴다
  await ns.edit('', '하나 둘');
  const b = ns.save();
  const c = ns.save(); // 도는 중 두 번 더 불러도 뒤따르는 저장은 하나
  await Promise.all([a, b, c]);
  expect(most).toBe(1);
  expect(calls.filter(([k]) => k === 'update')).toHaveLength(2);
  expect(b).toBe(c);
  expect(slots(kv)['note:1:70']).toMatchObject({ body: '하나 둘', dirty: false, base: 3 });
});

test('필기 REQ-06 · edit 바로 뒤(기다리지 않고) 부른 save는 그 글을 보낸다 — 새 장 · id 장 모두(줄에 선 쓰기를 기다린다)', async () => {
  const a = setup();
  await a.ns.start('new');
  void a.ns.edit('', '들은 말');
  await a.ns.save();
  expect(a.calls).toEqual([['create', { bookId: 3, title: '', body: '들은 말' }]]);

  const b = setup();
  b.kv.map.set('note:1:70', JSON.stringify({ title: '', body: '앞', focus: null, base: 1, dirty: false }));
  await b.ns.start({ id: 70 });
  void b.ns.edit('', '앞 들은 말');
  await b.ns.save();
  expect(b.calls).toEqual([['update', 70, { title: '', body: '앞 들은 말', revision: 1, imageAware: true }]]);
});

test('필기 REQ-06 · put 어댑터는 imageAware: true를 늘 싣고, 서버가 앞뒤 공백만 걷은 본문은 같은 글로 본다', async () => {
  const { api, calls } = fakeApi();
  const put = notePut(api.update);
  expect(await put(70, { title: 't', body: '  글  \n', revision: 4 })).toEqual({ id: 70, title: 't', body: '  글  \n', revision: 5 });
  expect(calls).toEqual([['update', 70, { title: 't', body: '  글  \n', revision: 4, imageAware: true }]]);
  const changed = notePut(async (id) => view({ id, body: '다른 글', revision: 2 }));
  expect((await changed(70, { title: '', body: '글', revision: 1 })).body).toBe('다른 글');
});

test('필기 REQ-07 · 저장된 장을 비우면 판을 실어 지우고(404도 지운 것) 새 장이 된다', async () => {
  for (const remove of [async () => ({ deleted: true }), async () => Promise.reject(new ApiError(404, '없음'))]) {
    const { kv, calls, ns } = setup({ remove });
    kv.map.set('note:1:70', JSON.stringify({ title: '제목', body: '글', focus: null, base: 6, dirty: false }));
    await ns.start({ id: 70 });
    await ns.edit('제목', '');
    expect(await ns.save()).toEqual({ kind: 'emptied' });
    expect(calls).toEqual([['remove', 70, 6]]);
    expect(kv.map.has('note:1:70')).toBe(false);
    expect('localId' in ns.page()).toBe(true);
    expect(newKeys(kv)).toEqual([]); // 제목만 남은 빈 장은 칸으로 들고 가지 않는다
  }
});

test('필기 REQ-07 · 지우기 409 = 지우지 않고 그쪽 판을 칸에 들인다', async () => {
  const { kv, calls, ns } = setup({ remove: async () => Promise.reject(new ApiError(409, '판')) });
  kv.map.set('note:1:70', JSON.stringify({ title: '', body: '글', focus: null, base: 6, dirty: false }));
  await ns.start({ id: 70 });
  await ns.edit('', '');
  expect(await ns.save()).toEqual({ kind: 'theirs', title: '', body: '그쪽 판' });
  expect(calls.map(([k]) => k)).toEqual(['remove', 'get']);
  expect(slots(kv)['note:1:70']).toMatchObject({ body: '그쪽 판', base: 9, dirty: false });
  expect(ns.page()).toEqual({ id: 70 });
});

test('필기 REQ-08 · 갱신 404 = 마지막 글로 새 장 칸을 만든다(gone 사이 친 글자 포함)', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const { kv, ns } = setup({
    update: async () => {
      await gate;
      throw new ApiError(404, '없음');
    },
  });
  kv.map.set('note:1:70', JSON.stringify({ title: '제목', body: '글', focus: null, base: 2, dirty: false }));
  await ns.start({ id: 70 });
  await ns.edit('제목', '글 하나');
  const saving = ns.save();
  await new Promise((r) => setTimeout(r, 0));
  await ns.edit('제목', '글 하나 둘'); // gone 사이 — id 칸에 쓴다(곧 버려진다)
  release();
  expect(await saving).toEqual({ kind: 'recreate' });
  expect(kv.map.has('note:1:70')).toBe(false);
  const [k] = newKeys(kv);
  expect(slots(kv)[k]).toMatchObject({ bookId: 3, title: '제목', body: '글 하나 둘', dirty: true });
  expect(ns.page()).toEqual({ localId: k.slice('note:1:new:'.length) });
});

test('필기 REQ-08 · 만들기 404 = bookGone · 칸은 남는다', async () => {
  const { kv, ns } = setup({ create: async () => Promise.reject(new ApiError(404, '책 없음')) });
  await ns.start('new');
  await ns.edit('', '글');
  expect(await ns.save()).toEqual({ kind: 'bookGone' });
  expect(newKeys(kv)).toHaveLength(1);
});

test('필기 REQ-08 · bookGone 상태 줄은 「공부 서재에서 뺀 책이에요 — …」다(404 기본 문구 「이 필기가 없어요 …」로 덮이지 않는다) · 다시 보내지 않는다', () => {
  const s = afterSave({ kind: 'saving' }, { kind: 'bookGone' });
  expect(s).toEqual({ kind: 'invalid', permanent: true, message: BOOK_GONE });
  expect(noteStatus(s, '글')).toEqual({ text: BOOK_GONE, tone: 'error', retry: false });
  expect(BOOK_GONE).toBe('공부 서재에서 뺀 책이에요 — 이 필기는 저장할 수 없어요');
});

test('필기 REQ-08 · 연결 실패 = offline · 칸은 dirty로 남는다(만들기 · 갱신 · 지우기)', async () => {
  const off = async () => Promise.reject(new NetworkError());
  const a = setup({ create: off });
  await a.ns.start('new');
  await a.ns.edit('', '글');
  expect(await a.ns.save()).toEqual({ kind: 'offline' });
  expect(slots(a.kv)[newKeys(a.kv)[0]]).toMatchObject({ dirty: true });

  const b = setup({ update: off });
  b.kv.map.set('note:1:70', JSON.stringify({ title: '', body: '글', focus: null, base: 2, dirty: true }));
  await b.ns.start({ id: 70 });
  expect(await b.ns.save()).toEqual({ kind: 'offline' });
  expect(slots(b.kv)['note:1:70'].dirty).toBe(true);

  const c = setup({ remove: off });
  c.kv.map.set('note:1:70', JSON.stringify({ title: '', body: '글', focus: null, base: 2, dirty: false }));
  await c.ns.start({ id: 70 });
  await c.ns.edit('', '');
  expect(await c.ns.save()).toEqual({ kind: 'offline' });
  expect(slots(c.kv)['note:1:70']).toMatchObject({ body: '', dirty: true });
});

test('필기 REQ-08 · 429 · 404 잠금은 다시 보내지 않고, 400은 고치면 다시 · 5xx는 「다시 저장」', () => {
  const saving = { kind: 'saving' } as const;
  const err = (status: number, msg: string) => ({ kind: 'error' as const, status, cause: new ApiError(status, msg) });
  const s429 = afterSave(saving, err(429, '필기를 너무 자주 만들었습니다'));
  expect(s429).toEqual({ kind: 'invalid', permanent: true, message: '필기를 너무 자주 만들었습니다' });
  expect(noteStatus(s429, '글')?.retry).toBe(false);
  const s400 = afterSave(saving, err(400, '본문이 비었어요'));
  expect(s400.kind).toBe('invalid');
  expect(noteStatus(s400, '글')).toEqual({ text: '본문이 비었어요', tone: 'error', retry: false });
  const s500 = afterSave(saving, err(500, '요청에 실패했어요 (500)'));
  expect(s500).toEqual({ kind: 'error', message: SAVE_FAIL });
  expect(noteStatus(s500, '글')).toEqual({ text: SAVE_FAIL, tone: 'error', retry: true });
  expect(afterSave(saving, { kind: 'offline' })).toEqual({ kind: 'error', message: OFFLINE });
});

test('필기 REQ-08 · 둘 다 남기기 = 그쪽 판을 새 필기로 먼저 만들고, 못 만들면 덮지 않는다 · 같은 글이면 만들지 않는다', async () => {
  const server = view({ title: '그쪽 제목', body: '그쪽 판', revision: 9 });
  const order: string[] = [];
  const keepMine = async () => {
    order.push('keep');
    return { kind: 'saved' as const, revision: 10 };
  };
  const ok = await keepNoteConflict('both', server, { mine: async () => ({ title: '', body: '내 글' }), create: async (b) => void order.push(`create ${JSON.stringify(b)}`), keepMine });
  expect(order).toEqual([`create ${JSON.stringify({ bookId: 3, title: '그쪽 제목', body: '그쪽 판' })}`, 'keep']);
  expect(ok).toEqual({ ok: true, r: { kind: 'saved', revision: 10 }, both: true });

  order.length = 0;
  const cause = new NetworkError();
  const failed = await keepNoteConflict('both', server, { mine: async () => ({ title: '', body: '내 글' }), create: async () => Promise.reject(cause), keepMine });
  expect(failed).toEqual({ ok: false, cause });
  expect(order).toEqual([]); // 덮지 않았다

  const same = await keepNoteConflict('both', server, { mine: async () => ({ title: '그쪽 제목', body: '그쪽 판\n' }), create: async () => void order.push('create'), keepMine });
  expect(order).toEqual(['keep']);
  expect(same).toMatchObject({ ok: true, both: false });

  // both = 사본을 만들었는가 — 덮기가 gone(고르는 사이 지워짐)이어도 사본은 섰다(재리뷰 — 안내가 죽은 코드였다)
  const gone = await keepNoteConflict('both', server, { mine: async () => ({ title: '', body: '내 글' }), create: async () => undefined, keepMine: async () => ({ kind: 'gone' as const }) });
  expect(gone).toEqual({ ok: true, r: { kind: 'gone' }, both: true });

  order.length = 0;
  await keepNoteConflict('mine', server, { mine: async () => ({ title: '', body: '내 글' }), create: async () => void order.push('create'), keepMine });
  expect(order).toEqual(['keep']);
});

test('필기 REQ-09 · 8000자를 넘으면 보내지 않는다 · 상태 줄 = 넘은 글자 수 / 1000자 안쪽 = 남은 글자 수', async () => {
  const { calls, ns } = setup();
  await ns.start('new');
  await ns.edit('', 'ㄱ'.repeat(8001));
  expect(await ns.save()).toEqual({ kind: 'skip' });
  expect(calls).toEqual([]);
  expect(noteStatus({ kind: 'dirty' }, 'ㄱ'.repeat(8003))).toEqual({ text: '8000자를 3자 넘었어요 — 줄여야 저장돼요.', tone: 'error', retry: false });
  expect(noteStatus({ kind: 'idle' }, 'ㄱ'.repeat(7500))).toEqual({ text: '500자 남았어요.', tone: 'muted', retry: false });
  expect(noteStatus({ kind: 'idle' }, 'ㄱ'.repeat(7000))).toBeNull();
});

test('필기 REQ-06 · 상태 줄: 저장 중… / 저장됨 · HH:MM / 비운 장 안내 / 오프라인 안내 / 오류 + 다시 저장', () => {
  const at = new Date(2026, 11, 21, 14, 5).toISOString();
  expect(noteStatus({ kind: 'saving' }, '글')).toEqual({ text: '저장 중…', tone: 'muted', retry: false });
  expect(noteStatus({ kind: 'saved', at }, '글')).toEqual({ text: '저장됨 · 14:05', tone: 'muted', retry: false });
  expect(noteStatus({ kind: 'emptied' }, '')).toEqual({ text: '본문이 빈 필기는 남기지 않아요 — 이어 쓰면 새로 저장돼요', tone: 'muted', retry: false });
  expect(noteStatus({ kind: 'error', message: OFFLINE }, '글')).toEqual({ text: OFFLINE, tone: 'error', retry: true });
  // 다시 충돌하면 무엇을 할지 말하고 「다시 고르기」를 준다(리뷰 PR 1525)
  expect(noteStatus({ kind: 'conflict', message: '판' }, '글')).toEqual({ text: CONFLICT_RETRY, tone: 'error', retry: true });
  expect(noteStatus({ kind: 'idle' }, '글')).toBeNull();
  // ok는 저장 중일 때만 saved로 — 그사이 고쳤으면(dirty) dirty가 남는다(한 번 더 돈다)
  expect(afterSave({ kind: 'saving' }, { kind: 'ok', page: { id: 1 }, at })).toEqual({ kind: 'saved', at });
  expect(afterSave({ kind: 'dirty' }, { kind: 'ok', page: { id: 1 }, at })).toEqual({ kind: 'dirty' });
  expect(afterSave({ kind: 'dirty' }, { kind: 'skip' })).toEqual({ kind: 'dirty' });
  expect(afterSave({ kind: 'saving' }, { kind: 'skip' })).toEqual({ kind: 'idle' });
  expect(afterSave({ kind: 'saving' }, { kind: 'recreate' })).toEqual({ kind: 'dirty' });
});

test('필기 REQ-03 · 이어 쓰기 칩은 서버에 없는 장 + 제목 · 본문이 빔 + 목록이 있을 때만', () => {
  expect(chipsOn({ localId: 'a' }, '', '', 2)).toBe(true);
  expect(chipsOn({ localId: 'a' }, '', '', 0)).toBe(false);
  expect(chipsOn({ localId: 'a' }, '제', '', 2)).toBe(false);
  expect(chipsOn({ localId: 'a' }, '', '글', 2)).toBe(false);
  expect(chipsOn({ id: 7 }, '', '', 2)).toBe(false);
});

test('필기 REQ-11 · 들은 말은 남은 자리(8000 − 본문 − 2)만큼 · 넘친 글자 수를 돌려준다', () => {
  expect(spokenPiece('앞', '  들은 말 ')).toEqual({ text: '들은 말', cut: 0 });
  expect(spokenPiece('ㄱ'.repeat(7995), '가나다라마')).toEqual({ text: '가나다', cut: 2 });
  expect(spokenPiece('ㄱ'.repeat(7998), '가나')).toEqual({ text: '', cut: 2 });
  expect(spokenPiece('ㄱ'.repeat(9000), '가')).toEqual({ text: '', cut: 1 });
});
