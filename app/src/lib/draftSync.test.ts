// 기기 초안 · 자동저장(v1 REQ-38 · PR-H 사양 REQ-141 · 142). KV는 AsyncStorage 꼴의 Map 가짜.
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

import { ApiError, NetworkError } from '../api/client';
import type { CreateMargin, DraftView, QuestionLog, SaveDraft, Turn } from '../api/types';
import { chatDoc, joinText, withTyped } from './chat';
import { adoptNewNote, clearAll, deleteNote, deviceLog, draftSync, keepLog, type KV, logKey, newNoteKey, pendingAll, sendNewNotes, shouldDiscard, slotKey, startNewNote, type SyncDoc } from './draftSync';
import { javaStrip, keptDoc } from './marginSave';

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

const server = (p: Partial<DraftView> = {}): DraftView => ({
  id: 7, bookId: 1, bookTitle: '데미안', title: '서버 제목', body: '서버 본문', revision: 3,
  questions: { rounds: [] }, aiUpdatedAt: null, aiRemainingToday: 20, aiConsent: true, ...p,
});

function setup(userId: number, put: (id: number, b: SaveDraft) => Promise<DraftView>, kv = memoryKV()) {
  const calls: SaveDraft[] = [];
  const sync = draftSync({ kv, userId, put: async (id, b) => { calls.push(b); return put(id, b); } });
  return { kv, calls, sync };
}

const echo = async (_id: number, b: SaveDraft) => server({ title: b.title, body: b.body, revision: b.revision + 1 });

test('REQ-38 · 서버 확인 전 본문은 그 userId 칸에 남는다', async () => {
  const { kv, sync } = setup(1, async () => { throw new NetworkError(); });
  await sync.open(server());
  await sync.edit(7, { body: '끊긴 동안 쓴 글' });
  expect(await sync.flush(7)).toEqual({ kind: 'offline' });
  const slot = JSON.parse(kv.map.get(slotKey(1, 7))!);
  expect(slot).toMatchObject({ body: '끊긴 동안 쓴 글', dirty: true, base: 3 });
  // 다시 열면 서버 글이 아니라 칸의 글
  expect((await sync.open(server())).body).toBe('끊긴 동안 쓴 글');
});

test('REQ-38 · 409면 선택 상태로 가고 로컬 본문을 버리지 않는다', async () => {
  const { kv, sync } = setup(1, async () => { throw new ApiError(409, '다른 기기에서 이 글이 바뀌었어요 — 그쪽을 불러와 주세요'); });
  await sync.open(server());
  await sync.edit(7, { body: '이 기기에서 쓴 글' });
  expect(await sync.flush(7)).toEqual({ kind: 'conflict' });
  expect(JSON.parse(kv.map.get(slotKey(1, 7))!)).toMatchObject({ body: '이 기기에서 쓴 글', dirty: true });

  // 「이 기기 것 유지」 = 서버 판으로 다시 PUT · 「그쪽 불러오기」 = 칸을 서버 글로(띠 질문은 남긴다)
  const keep = setup(1, echo, kv);
  expect(await keep.sync.keepMine(7, server({ revision: 9 }))).toEqual({ kind: 'saved', revision: 10 });
  expect(keep.calls.at(-1)).toMatchObject({ body: '이 기기에서 쓴 글', revision: 9 });
  await keep.sync.edit(7, { body: '또 고침', focus: '띠 질문인가요?' });
  const theirs = await keep.sync.takeTheirs(7, server({ body: '그쪽 글', revision: 12 }));
  expect(theirs).toEqual({ title: '서버 제목', body: '그쪽 글', focus: '띠 질문인가요?', base: 12, dirty: false });
});

test('REQ-38 · PUT 응답 본문이 보낸 것과 다르면 기기 초안을 지우지 않고 알린다', async () => {
  const { kv, sync } = setup(1, async (_id, b) => server({ body: '서버가 바꾼 본문', revision: b.revision + 1 }));
  await sync.open(server());
  await sync.edit(7, { body: '보낸 본문' });
  expect(await sync.flush(7)).toEqual({ kind: 'mismatch', revision: 4 });
  expect(JSON.parse(kv.map.get(slotKey(1, 7))!)).toMatchObject({ body: '보낸 본문', dirty: true });

  // 대조군 — 같으면 저장됨이고 칸은 깨끗해진다
  const ok = setup(1, echo);
  await ok.sync.open(server());
  await ok.sync.edit(7, { body: '보낸 본문' });
  expect(await ok.sync.flush(7)).toEqual({ kind: 'saved', revision: 4 });
  expect(JSON.parse(ok.kv.map.get(slotKey(1, 7))!)).toMatchObject({ dirty: false, base: 4 });
});

test('REQ-38 · 다른 userId로 로그인하면 앞 사람 초안을 보지도 보내지도 않는다', async () => {
  const kv = memoryKV();
  const first = setup(1, async () => { throw new NetworkError(); }, kv);
  await first.sync.open(server());
  await first.sync.edit(7, { body: '앞 사람의 비밀 글', focus: '앞 사람 질문인가요?' });
  await first.sync.flush(7);

  const second = setup(2, echo, kv);
  const opened = await second.sync.open(server());
  expect(opened.body).toBe('서버 본문');
  expect(opened.focus).toBeNull();
  await second.sync.edit(7, { title: '두 번째 사람 제목' });
  await second.sync.flush(7);
  expect(second.calls.map((c) => c.body)).toEqual(['서버 본문']);
  expect(JSON.stringify(second.calls)).not.toContain('앞 사람');
  expect(await pendingAll(kv, 2)).toBe(0);
  expect(await pendingAll(kv, 1)).toBe(1);
  await clearAll(kv, 2);
  expect(await pendingAll(kv, 1)).toBe(1); // 남의 칸은 지우지 않는다
});

test('REQ-38 · 404면 그 기기 초안을 버린다', async () => {
  const { kv, sync } = setup(1, async () => { throw new ApiError(404, '글을 찾을 수 없어요'); });
  await sync.open(server());
  await sync.edit(7, { body: '지워진 글에 쓴 것' });
  expect(await sync.flush(7)).toEqual({ kind: 'gone' });
  expect(kv.map.has(slotKey(1, 7))).toBe(false);
});

test('REQ-38 · 띠의 질문은 그 글의 칸에 남고 다른 글·다른 userId에는 보이지 않는다', async () => {
  const kv = memoryKV();
  const a = setup(1, echo, kv);
  await a.sync.open(server());
  await a.sync.edit(7, { focus: '띠에 올린 질문인가요?' });
  expect(JSON.parse(kv.map.get(slotKey(1, 7))!).dirty).toBe(false); // 띠만 바꾼 것은 저장할 글이 아니다
  expect((await a.sync.open(server())).focus).toBe('띠에 올린 질문인가요?');
  expect((await a.sync.open(server({ id: 8 }))).focus).toBeNull();
  expect((await setup(2, echo, kv).sync.open(server())).focus).toBeNull();
});

test('REQ-38 · 제목·본문 편집을 기다리지 않고 연달아 불러도 둘 다 칸에 남고 저장에 실린다', async () => {
  const { calls, sync } = setup(1, echo);
  await sync.open(server());
  // 화면은 글자마다 edit를 기다리지 않고 부른다 — 읽고 쓰기가 엇갈리면 앞의 편집이 사라진다
  void sync.edit(7, { title: '새 제목' });
  void sync.edit(7, { body: '새 본문' });
  await sync.flush(7);
  expect(calls).toEqual([{ title: '새 제목', body: '새 본문', revision: 3 }]);
});

test('REQ-37 · 내보낸 표시 PUT은 고친 것이 없어도 가고 칸의 판을 올린다(다음 저장이 409가 아니다)', async () => {
  const { calls, kv, sync } = setup(1, echo);
  await sync.open(server());
  expect(await sync.flush(7, { exported: true })).toEqual({ kind: 'saved', revision: 4 });
  expect(calls).toEqual([{ title: '서버 제목', body: '서버 본문', revision: 3, exported: true }]);
  expect(JSON.parse(kv.map.get(slotKey(1, 7))!).base).toBe(4);
  await sync.edit(7, { body: '내보낸 뒤 고침' });
  await sync.flush(7);
  expect(calls[1]).toEqual({ title: '서버 제목', body: '내보낸 뒤 고침', revision: 4 });
});

test('U-137 · 410(옮긴 글)이면 칸을 지우지 않고 서버 평문 그대로 「저장하지 못함」 갈래', async () => {
  const moved = '이 글은 여백으로 옮겨졌어요 — 앱을 닫았다가 다시 열어 주세요';
  const { kv, sync } = setup(1, async () => { throw new ApiError(410, moved); });
  await sync.open(server());
  await sync.edit(7, { body: '옮기기 전에 쓴 글' });
  expect(await sync.flush(7)).toMatchObject({ kind: 'error', message: moved });
  expect(JSON.parse(kv.map.get(slotKey(1, 7))!)).toMatchObject({ body: '옮기기 전에 쓴 글', dirty: true });
});

test('F1 §4.5 · 서버 문구 없는 저장 실패는 「쪽지를 저장하지 못했어요」(쪽지 화면이 이 칸을 쓴다)', async () => {
  const { sync } = setup(1, async () => { throw new ApiError(500, '요청에 실패했어요 (500)'); }, memoryKV());
  await sync.open(server());
  await sync.edit(7, { body: '고침' });
  expect(await sync.flush(7)).toMatchObject({ kind: 'error', message: '쪽지를 저장하지 못했어요 — 잠시 뒤 다시 해 주세요' });
});

// 고정 테스트(지금 코드에서도 초록) — lib 몫만 잡는다: draftSync.edit에 focus만 넘겼을 때 title · body · dirty가 바뀌는 회귀.
// 화면 pick()이 무엇을 넘기는지는 questions.test(pickPatch 키 = focus뿐)와 금지 표(pick 본문에 생각 칸을 바꾸는 호출 0)가 본다(A1 리뷰 3).
test('REQ-221 · 질문 고르기는 띠만 바꾼다 — 생각 · 옮긴 문장 칸 그대로 · 저장할 글이 아니다', async () => {
  const { calls, kv, sync } = setup(1, echo, memoryKV());
  await sync.open(server({ title: '옮긴 문장', body: '내 생각' }));
  await sync.edit(7, { focus: '그 길에서 무엇이 처음 보였나요?' });
  expect(JSON.parse(kv.map.get(slotKey(1, 7))!)).toEqual({ title: '옮긴 문장', body: '내 생각', focus: '그 길에서 무엇이 처음 보였나요?', base: 3, dirty: false });
  await sync.flush(7);
  expect(calls).toEqual([]);
});

// 여백 오프라인 열기 — 서버 판 없이 그 쪽지 칸을 그대로 읽는다(설계 §5.2)
test('REQ-392 · local은 서버 글 없이 그 쪽지 칸을 그대로 돌려준다 — 옮긴 문장 · 생각 · 띠 질문 · 판 · dirty 그대로 · 없으면 null · 칸을 바꾸지 않는다', async () => {
  const kv = memoryKV();
  const slot = { title: '옮긴 문장', body: '끊긴 동안 쓴 생각', focus: '띠 질문인가요?', base: 5, dirty: true };
  kv.map.set(slotKey(1, 7, 'margin'), JSON.stringify(slot));
  const before = [...kv.map.entries()];
  const put = jest.fn();
  const sync = draftSync({ kv, userId: 1, prefix: 'margin', put });
  expect(await sync.local(7)).toEqual(slot);
  expect(await sync.local(8)).toBeNull();
  expect([...kv.map.entries()]).toEqual(before);
  expect(put).not.toHaveBeenCalled();
});

test('REQ-392 · local은 앞서 부른 edit 뒤에 읽는다(한 줄 — 기다리지 않고 부른 편집도 보인다)', async () => {
  const { sync } = setup(1, echo, memoryKV());
  await sync.open(server({ title: '옮긴 문장', body: '처음' }));
  void sync.edit(7, { body: '기다리지 않은 편집' });
  expect(await sync.local(7)).toMatchObject({ body: '기다리지 않은 편집', dirty: true });
});

describe('REQ-229 · 기기 칸 접두어 셋(J80)', () => {
  const dirty = JSON.stringify({ dirty: true });
  const clean = JSON.stringify({ dirty: false });

  test('REQ-229 · 접두어 인자 — margin · blog 칸은 그 접두어로 쓰고 셈도 그 접두어만', async () => {
    const kv = memoryKV();
    const m = draftSync({ kv, userId: 1, put: async () => { throw new NetworkError(); }, prefix: 'margin' });
    await m.open(server({ id: 70 }));
    await m.edit(70, { body: '쪽지' });
    expect(slotKey(1, 70, 'margin')).toBe('margin:1:70');
    expect(slotKey(1, 5, 'blog')).toBe('blog:1:5');
    expect(kv.map.has('margin:1:70')).toBe(true);
    expect(kv.map.has(slotKey(1, 70))).toBe(false);
    expect(JSON.parse(kv.map.get('margin:1:70')!)).toMatchObject({ body: '쪽지', dirty: true });
    await m.drop(70);
    expect(kv.map.size).toBe(0);
  });

  test('REQ-229 · pendingAll = draft · margin · blog dirty 칸 합(다른 userId 0)', async () => {
    const kv = memoryKV();
    kv.map.set('draft:1:7', dirty);
    kv.map.set('margin:1:70', dirty);
    kv.map.set('margin:1:new:abc', dirty);
    kv.map.set('blog:1:5', dirty);
    kv.map.set('blog:1:6', clean);
    kv.map.set('draft:10:7', dirty); // userId 10 — 「1:」 접두로 걸리면 안 된다
    kv.map.set('margin:2:70', dirty);
    kv.map.set('booktimer.other', dirty);
    expect(await pendingAll(kv, 1)).toBe(4);
    expect(await pendingAll(kv, 3)).toBe(0);
  });

  test('REQ-229 · clearAll이 그 userId의 세 접두어를 다 지운다(남의 칸 · 다른 키는 남는다)', async () => {
    const kv = memoryKV();
    for (const k of ['draft:1:7', 'margin:1:70', 'margin:1:new:abc', 'blog:1:5', 'draft:10:7', 'margin:2:70', 'booktimer.other']) kv.map.set(k, clean);
    await clearAll(kv, 1);
    expect([...kv.map.keys()].sort()).toEqual(['booktimer.other', 'draft:10:7', 'margin:2:70']);
  });

  test('필기 REQ-10 · note: 칸도 pendingAll이 세고 clearAll이 지운다', async () => {
    const kv = memoryKV();
    kv.map.set('note:1:70', dirty);
    kv.map.set('note:1:new:abc', dirty);
    kv.map.set('note:1:71', clean);
    kv.map.set('note:2:70', dirty); // 다른 사람 칸
    expect(await pendingAll(kv, 1)).toBe(2);
    await clearAll(kv, 1);
    expect([...kv.map.keys()]).toEqual(['note:2:70']);
  });

  // 타이머 오프라인 T0 — 측정 칸(timer:{uid}:state — 마지막 대시보드 · T2부터 원장)도 로그아웃 · 탈퇴에서 지운다(설계 §6.9)
  test('REQ-364 · clearAll은 timer 칸(캐시 · 원장)도 지운다 · 다른 사용자 칸 · 글 수 세기는 그대로', async () => {
    const kv = memoryKV();
    kv.map.set('timer:1:state', dirty); // dirty 필드가 있어도 글 수에 들지 않아야 한다
    kv.map.set('timer:10:state', clean); // userId 10 — 「1:」 접두로 걸리면 안 된다
    kv.map.set('draft:1:7', dirty);
    expect(await pendingAll(kv, 1)).toBe(1); // 글 칸만 센다(측정 칸의 dirty 같은 필드를 세지 않는다)
    await clearAll(kv, 1);
    expect([...kv.map.keys()].sort()).toEqual(['timer:10:state']);
  });

  test('REQ-229 · 같은 책 새 쪽지 둘(오프라인)이 서로 다른 칸 · 칸 안에 bookId(책 없으면 null)', async () => {
    const kv = memoryKV();
    const a = await startNewNote(kv, 1, { bookId: 3, quote: null, text: '첫째', dirty: true });
    const b = await startNewNote(kv, 1, { bookId: 3, quote: null, text: '둘째', dirty: true });
    const c = await startNewNote(kv, 1, { bookId: null, quote: null, text: '책 없음', dirty: true });
    expect(new Set([a, b, c]).size).toBe(3);
    expect(newNoteKey(1, a)).toMatch(/^margin:1:new:/);
    expect(JSON.parse(kv.map.get(newNoteKey(1, a))!)).toEqual({ bookId: 3, quote: null, text: '첫째', dirty: true });
    expect(JSON.parse(kv.map.get(newNoteKey(1, b))!).text).toBe('둘째');
    expect(JSON.parse(kv.map.get(newNoteKey(1, c))!).bookId).toBeNull();
    expect(await pendingAll(kv, 1)).toBe(3);
  });

  // A1 리뷰 10 — id 칸은 draftSync Slot 꼴이어야 한다. 원형을 복사하면 takeTheirs 전에 앱이 죽었을 때 그 쪽지가 열 때마다 깨진다.
  test('REQ-229 · 새 쪽지 칸이 첫 POST 뒤 id 칸으로 옮겨진다 — Slot 꼴(title = 옮긴 문장 · body = 생각 · 띠 질문 · 판 0 · dirty)', async () => {
    const kv = memoryKV();
    const local = await startNewNote(kv, 1, { bookId: 3, quote: null, text: '오프라인에서 쓴 쪽지', dirty: true });
    await adoptNewNote(kv, 1, local, 70);
    expect(kv.map.has(newNoteKey(1, local))).toBe(false);
    expect(JSON.parse(kv.map.get(slotKey(1, 70, 'margin'))!)).toEqual({ title: '', body: '오프라인에서 쓴 쪽지', focus: null, base: 0, dirty: true });
    const quoted = await startNewNote(kv, 1, { bookId: 3, quote: '옮긴 문장', text: '생각', dirty: true, focus: '띠 질문인가요?' });
    await adoptNewNote(kv, 1, quoted, 71);
    expect(JSON.parse(kv.map.get(slotKey(1, 71, 'margin'))!)).toEqual({ title: '옮긴 문장', body: '생각', focus: '띠 질문인가요?', base: 0, dirty: true });
    // 그 칸을 바로 열어도(takeTheirs 전에 앱이 죽은 경우) 글이 문자열로 나온다
    const opened = await draftSync({ kv, userId: 1, put: echo, prefix: 'margin' }).open(server({ id: 71, title: '옮긴 문장', body: '생각', revision: 0 }));
    expect(shouldDiscard({ title: opened.title, body: opened.body, rounds: 0 })).toBe(false);
  });

  // A1 리뷰 9 — 앱 시작 동기화가 지금 화면이 쓰는 새 쪽지 칸까지 보내면 쪽지가 둘이 된다. 넘겨받은 키(시작 때 스냅숏)만 보낸다.
  test('REQ-229 · 보낼 키를 넘기면 그 키만 보낸다(그 뒤 생긴 칸은 화면 몫)', async () => {
    const kv = memoryKV();
    kv.map.set(newNoteKey(1, 'old'), JSON.stringify({ bookId: 3, quote: null, text: '지난 실행', dirty: true }));
    kv.map.set(newNoteKey(1, 'live'), JSON.stringify({ bookId: 3, quote: null, text: '지금 쓰는 중', dirty: true }));
    const sent: string[] = [];
    await sendNewNotes(kv, 1, async (b) => void sent.push(b.text), [newNoteKey(1, 'old')]);
    expect(sent).toEqual(['지난 실행']);
    expect(kv.map.has(newNoteKey(1, 'live'))).toBe(true);
  });

  // J100 — 앱이 꺼져 남은 새 쪽지 칸은 목록에 안 보여 다시 열 길이 없다 → 앱이 켜질 때(draftMigrate 다음) 보낸다.
  test('REQ-229 · 앱이 켜질 때 dirty 새 쪽지 칸을 보내고 지운다 · 빈 칸은 보내지 않고 지운다 · 실패(연결 · 404)면 그대로 · 다른 userId 칸은 건드리지 않는다', async () => {
    const kv = memoryKV();
    const put = (k: string, v: object) => kv.map.set(k, JSON.stringify(v));
    put(newNoteKey(1, 'sent'), { bookId: 3, quote: '옮긴 문장', text: '생각', dirty: true });
    put(newNoteKey(1, 'bookless'), { bookId: null, quote: null, text: '책 없는 생각', dirty: true });
    put(newNoteKey(1, 'empty'), { bookId: 3, quote: '  ', text: '\n', dirty: true });
    put(newNoteKey(1, 'offline'), { bookId: 4, quote: null, text: '끊긴 쪽지', dirty: true });
    put(newNoteKey(1, 'gone'), { bookId: 5, quote: null, text: '책이 지워진 쪽지', dirty: true });
    put(newNoteKey(2, 'other'), { bookId: 3, quote: null, text: '남의 칸', dirty: true });
    put('margin:1:70', { dirty: true }); // id 칸 — 화면이 연다(여기 몫 아님)
    const sent: CreateMargin[] = [];
    await sendNewNotes(kv, 1, async (b) => {
      sent.push(b);
      if (b.bookId === 4) throw new NetworkError();
      if (b.bookId === 5) throw new ApiError(404, '책을 찾을 수 없어요');
    });
    expect(sent).toEqual(expect.arrayContaining([
      { bookId: 3, quote: '옮긴 문장', text: '생각' },
      { bookId: null, quote: null, text: '책 없는 생각' },
    ]));
    expect(sent).toHaveLength(4); // 빈 칸 · 남의 칸은 보내지 않는다
    expect([...kv.map.keys()].sort()).toEqual(['margin:1:70', newNoteKey(1, 'gone'), newNoteKey(1, 'offline'), newNoteKey(2, 'other')].sort());
  });
});

// A1 리뷰 8 — 목록에서 지운 쪽지의 기기 칸이 남으면 로그아웃 · 탈퇴 확인이 거짓 「저장 안 된 글」을 센다(다시 열 길도 없다).
test('목록에서 쪽지 지우기 — 서버가 지운 뒤 그 쪽지 칸도 지운다 · 서버가 실패하면 칸을 남기고 던진다', async () => {
  const kv = memoryKV();
  kv.map.set(slotKey(1, 70, 'margin'), JSON.stringify({ title: '', body: '떠날 때 못 보낸 글', focus: null, base: 2, dirty: true }));
  kv.map.set(slotKey(1, 71, 'margin'), JSON.stringify({ title: '', body: '다른 쪽지', focus: null, base: 1, dirty: true }));
  const deleted: number[] = [];
  await deleteNote(kv, 1, 70, async (id) => void deleted.push(id));
  expect(deleted).toEqual([70]);
  expect(kv.map.has(slotKey(1, 70, 'margin'))).toBe(false);
  expect(await pendingAll(kv, 1)).toBe(1); // 다른 쪽지 칸은 그대로

  await expect(deleteNote(kv, 1, 71, async () => { throw new NetworkError(); })).rejects.toBeInstanceOf(NetworkError);
  expect(kv.map.has(slotKey(1, 71, 'margin'))).toBe(true);
  await deleteNote(kv, null, 71, async () => undefined); // 로그인 정보가 없으면 칸은 건드리지 않는다
  expect(kv.map.has(slotKey(1, 71, 'margin'))).toBe(true);
});

// 재리뷰 E — 설계 §5.11 R1: 404는 서버의 확답(이미 없다) · 지운 뜻이 이긴다. flushOnce의 404와 같이 칸을 지우고 줄을 뺀다.
test('목록에서 쪽지 지우기 — 404면 칸을 지우고 던지지 않는다 · 그 밖의 오류는 그대로 던지고 칸을 남긴다', async () => {
  const kv = memoryKV();
  kv.map.set(slotKey(1, 70, 'margin'), JSON.stringify({ title: '', body: '다른 기기에서 지운 쪽지', focus: null, base: 2, dirty: true }));
  kv.map.set(slotKey(1, 71, 'margin'), JSON.stringify({ title: '', body: '서버 오류', focus: null, base: 1, dirty: true }));
  await expect(deleteNote(kv, 1, 70, async () => { throw new ApiError(404, '글을 찾을 수 없습니다'); })).resolves.toBeUndefined();
  expect(kv.map.has(slotKey(1, 70, 'margin'))).toBe(false);
  await expect(deleteNote(kv, 1, 71, async () => { throw new ApiError(500, '요청에 실패했어요 (500)'); })).rejects.toMatchObject({ status: 500 });
  expect(kv.map.has(slotKey(1, 71, 'margin'))).toBe(true);
});

test('REQ-142 · 제목·본문이 공백뿐이고 받은 질문이 0인 글만 나갈 때 지운다', () => {
  expect(shouldDiscard({ title: '', body: '  \n', rounds: 0 })).toBe(true);
  expect(shouldDiscard({ title: '', body: 'a', rounds: 0 })).toBe(false);
  expect(shouldDiscard({ title: '제목', body: '', rounds: 0 })).toBe(false);
  expect(shouldDiscard({ title: '', body: '', rounds: 1 })).toBe(false);
});

// ── 여백 채팅 PR-2 — 칸의 차례(설계 2026-12-13-margin-owl-chat §5.3). 새 꼴 칸: body = 입력칸 글(unsent) · turns = 보낸 차례 ──────
describe('REQ-722 · 칸의 차례 저장 · 대조', () => {
  const tn = (text: string, round: number | null = null, question: number | null = null): Turn => ({ text, round, question });
  const doc = (p: Partial<SyncDoc> = {}): SyncDoc => ({ id: 7, title: '옮긴 문장', body: '', revision: 3, ...p });
  type Put = (id: number, b: SaveDraft & { turns?: Turn[] }) => Promise<SyncDoc>;
  function marginSetup(put: Put, kv = memoryKV()) {
    const calls: (SaveDraft & { turns?: Turn[] })[] = [];
    const sync = draftSync({ kv, userId: 1, prefix: 'margin', put: async (id, b) => { calls.push(b); return put(id, b); } });
    const slot = () => JSON.parse(kv.map.get(slotKey(1, 7, 'margin'))!);
    return { kv, calls, sync, slot };
  }
  // 새 서버 + 새 put 어댑터 꼴 — 서버가 저장한 판을 keptDoc으로 칸 꼴에 맞춘다(PR-3 화면이 쓸 꼴)
  const view = (b: SaveDraft & { turns?: Turn[] }, turns: Turn[] | undefined, text: string) =>
    ({ id: 7, title: b.title, revision: b.revision + 1, ...keptDoc(b, { text, turns, unsent: turns === undefined ? undefined : javaStrip(b.body) }) });

  test('REQ-722 · 차례 바뀜은 dirty · 응답 차례가 다르면 mismatch · 공백만 다르면 보낸 글', async () => {
    const { sync, slot, calls } = marginSetup(async (_id, b) => view(b, b.turns!.map((x) => ({ ...x, text: javaStrip(x.text) })), ''));
    await sync.open(doc({ turns: [tn('처음')] }));
    await sync.edit(7, { focus: '고른 질문인가요?' });
    expect(slot().dirty).toBe(false); // 질문 고르기만이면 저장할 글이 아니다(그대로)
    await sync.edit(7, { turns: [tn('처음'), tn(' 보낸 답 ', 0, 1)] });
    expect(slot()).toMatchObject({ dirty: true, turns: [tn('처음'), tn(' 보낸 답 ', 0, 1)] });
    expect(await sync.flush(7)).toEqual({ kind: 'saved', revision: 4 }); // 서버가 공백만 걷었다 — 보낸 글
    expect(calls.at(-1)?.turns).toEqual([tn('처음'), tn(' 보낸 답 ', 0, 1)]);
    expect(slot()).toMatchObject({ dirty: false, base: 4, turns: [tn('처음'), tn(' 보낸 답 ', 0, 1)] });

    // 응답 차례가 다르면 mismatch — 칸을 지우지 않는다
    const other = marginSetup(async (_id, b) => ({ id: 7, title: b.title, body: b.body, revision: b.revision + 1, turns: [tn('서버가 바꾼 차례')] }));
    await other.sync.open(doc({ turns: [tn('처음')] }));
    await other.sync.edit(7, { turns: [tn('처음'), tn('답', 0, 1)] });
    expect(await other.sync.flush(7)).toEqual({ kind: 'mismatch', revision: 4 });
    expect(other.slot()).toMatchObject({ dirty: true, turns: [tn('처음'), tn('답', 0, 1)] });
  });

  test('REQ-722 · 서버가 지운 참조는 불일치가 아니다', async () => {
    const dropRefs = (b: SaveDraft & { turns?: Turn[] }) => b.turns!.map((x) => ({ ...x, round: null, question: null })); // 기록에 없는 참조(REQ-703)
    const { sync, slot, calls } = marginSetup(async (_id, b) => view(b, dropRefs(b), ''));
    await sync.open(doc({ turns: [] }));
    await sync.edit(7, { turns: [tn('답', 4, 0)] });
    expect(await sync.flush(7)).toEqual({ kind: 'saved', revision: 4 });
    expect(slot().dirty).toBe(false);
    await sync.flush(7);
    expect(calls).toHaveLength(1); // dirty가 되풀이되지 않는다
    // 대조군 — keptDoc 없이 서버 차례를 그대로 대조하면 mismatch가 난다
    const raw = marginSetup(async (_id, b) => ({ id: 7, title: b.title, body: b.body, revision: b.revision + 1, turns: dropRefs(b) }));
    await raw.sync.open(doc({ turns: [] }));
    await raw.sync.edit(7, { turns: [tn('답', 4, 0)] });
    expect(await raw.sync.flush(7)).toEqual({ kind: 'mismatch', revision: 4 });
  });

  test('REQ-722 · turns 없이 보낸 칸은 차례를 대조하지 않는다', async () => {
    // PR-2만 실린 앱: 옛 화면은 turns 없는 칸(body = 글 전체)으로 돈다 — 응답에 무엇이 와도 차례는 보지 않는다
    const { sync, slot, calls } = marginSetup(async (_id, b) => ({ id: 7, title: b.title, body: b.body, revision: b.revision + 1, turns: [tn(b.body)] }));
    await sync.open(doc({ body: '옛 글' }));
    await sync.edit(7, { body: '옛 글 고침' });
    expect(await sync.flush(7)).toEqual({ kind: 'saved', revision: 4 });
    expect('turns' in calls[0]).toBe(false); // 옛 칸은 PUT 몸에 turns 키가 없다
    expect(slot()).toMatchObject({ dirty: false });
    expect('turns' in slot()).toBe(false);
  });

  test('REQ-722 · 저장소에서 따로 읽은 같은 차례는 dirty가 아니다', async () => {
    // 응답 차례 = 보낸 차례를 JSON으로 왕복한 새 배열 — 동일성(!==)이 아니라 구조로 비교해야 깨끗해진다
    const { sync, slot } = marginSetup(async (_id, b) => ({ id: 7, title: b.title, body: b.body, revision: b.revision + 1, turns: JSON.parse(JSON.stringify(b.turns)) }));
    await sync.open(doc({ turns: [tn('처음')] }));
    await sync.edit(7, { body: '쓰는 중', turns: [tn('처음'), tn('답', 0, 0)] });
    expect(await sync.flush(7)).toEqual({ kind: 'saved', revision: 4 });
    expect(slot()).toMatchObject({ dirty: false, body: '쓰는 중' });
  });

  test('REQ-712 · 옛 칸은 첫 편집에 새 꼴이 되고 옛 글은 turns에 남는다', async () => {
    const { sync, slot } = marginSetup(async () => { throw new NetworkError(); });
    await sync.open(doc({ body: '옛 글 전체' })); // 옛 칸(turns 없음)
    const d = withTyped(chatDoc(slot()), 'unsent', '새로 쓰는 글');
    await sync.edit(7, { body: d.unsent, turns: d.turns }); // 화면의 칸 쓰기는 늘 둘을 함께
    expect(slot()).toMatchObject({ body: '새로 쓰는 글', turns: [tn('옛 글 전체')], dirty: true });
    expect(joinText(chatDoc(slot()))).toBe('옛 글 전체\n\n새로 쓰는 글');
  });

  test('REQ-723 · 앱 시작 재전송이 차례를 싣는다', async () => {
    const kv = memoryKV();
    const turns = [tn('처음 생각')];
    await startNewNote(kv, 1, { bookId: 3, quote: '옮긴 문장', text: '처음 생각\n\n쓰는 중', turns, unsent: '쓰는 중', dirty: true });
    await startNewNote(kv, 1, { bookId: 4, quote: null, text: '옛 새 쪽지', dirty: true });
    const sent: CreateMargin[] = [];
    await sendNewNotes(kv, 1, async (b) => void sent.push(b));
    expect(sent).toContainEqual({ bookId: 3, quote: '옮긴 문장', text: '처음 생각\n\n쓰는 중', turns, unsent: '쓰는 중' });
    expect(sent.find((b) => b.bookId === 4)).toStrictEqual({ bookId: 4, quote: null, text: '옛 새 쪽지' }); // 옛 칸은 지금처럼 text만

    // 첫 POST 뒤 id 칸 = 새 꼴(body = unsent · turns) — 옛 새 쪽지 칸은 지금처럼 body = text
    const kv2 = memoryKV();
    const a = await startNewNote(kv2, 1, { bookId: 3, quote: '옮긴 문장', text: '처음 생각\n\n쓰는 중', turns, unsent: '쓰는 중', dirty: true });
    await adoptNewNote(kv2, 1, a, 80);
    expect(JSON.parse(kv2.map.get(slotKey(1, 80, 'margin'))!)).toEqual({ title: '옮긴 문장', body: '쓰는 중', turns, focus: null, base: 0, dirty: true });

    // 차례는 있고 unsent가 없는 칸 → body = '' (text로 채우면 이은 글이 입력칸에 들어가 글이 겹친다)
    const b = await startNewNote(kv2, 1, { bookId: 3, quote: null, text: '처음 생각', turns, dirty: true });
    await adoptNewNote(kv2, 1, b, 81);
    expect(JSON.parse(kv2.map.get(slotKey(1, 81, 'margin'))!).body).toBe('');
  });
});

// 오프라인으로 연 쪽지의 질문 기록 사본(REQ-754 · 설계 §4.9 · §17.4) — 칸과 다른 키 · 서버로 보내지 않는다 · 미전송으로 세지 않는다
describe('REQ-754 · 질문 기록 사본', () => {
  const log: QuestionLog = { rounds: [{ step: 'FOLLOW', at: '2026-12-14T10:00:00Z', focus: null, bodyChars: 40, after: 2, questions: [{ text: '그 골목은 어땠나요?', anchor: '세탁소 골목' }] }] };
  const marginSlot = JSON.stringify({ title: '', body: '쓰는 중', focus: null, base: 2, dirty: false });

  test('REQ-754 · 질문 기록 사본은 칸과 다른 키에 두고 그대로 읽힌다 · 없거나 깨졌으면 null', async () => {
    const kv = memoryKV();
    kv.map.set(slotKey(1, 70, 'margin'), marginSlot);
    expect(await deviceLog(kv, 1, 70)).toBeNull(); // 키가 없다
    await keepLog(kv, 1, 70, log);
    expect(logKey(1, 70)).toBe('margin:1:log:70');
    expect(logKey(1, 70)).not.toBe(slotKey(1, 70, 'margin'));
    expect(await deviceLog(kv, 1, 70)).toEqual(log);
    expect(kv.map.get(slotKey(1, 70, 'margin'))).toBe(marginSlot); // 같은 id 칸은 그대로
    expect(await deviceLog(kv, 2, 70)).toBeNull(); // 다른 사용자
    kv.map.set(logKey(1, 70), '{');
    expect(await deviceLog(kv, 1, 70)).toBeNull();
    kv.map.set(logKey(1, 70), '{"rounds":1}');
    expect(await deviceLog(kv, 1, 70)).toBeNull();
  });

  test('REQ-754 · 사본은 미전송으로 세지 않고 로그아웃이 지운다(dirty 칸은 센다 — 양성 대조)', async () => {
    const kv = memoryKV();
    await keepLog(kv, 1, 70, log);
    expect(await pendingAll(kv, 1)).toBe(0);
    kv.map.set(slotKey(1, 71, 'margin'), JSON.stringify({ title: '', body: '못 보낸 글', focus: null, base: 1, dirty: true }));
    expect(await pendingAll(kv, 1)).toBe(1);
    await clearAll(kv, 1);
    expect(kv.map.has(logKey(1, 70))).toBe(false);
  });

  test('REQ-754 · 쪽지 지우기 · 열 때 404 · 저장 404가 사본도 지운다', async () => {
    // 목록에서 지우기
    const kv = memoryKV();
    await keepLog(kv, 1, 70, log);
    await deleteNote(kv, 1, 70, async () => undefined);
    expect(kv.map.has(logKey(1, 70))).toBe(false);

    // 열 때 404 — 화면은 readNote가 drop(id)을 부른다
    const kv2 = memoryKV();
    await keepLog(kv2, 1, 7, log);
    const s2 = draftSync({ kv: kv2, userId: 1, prefix: 'margin', put: echo });
    await s2.drop(7);
    expect(kv2.map.has(logKey(1, 7))).toBe(false);

    // 저장 404
    const kv3 = memoryKV();
    await keepLog(kv3, 1, 7, log);
    const s3 = draftSync({ kv: kv3, userId: 1, prefix: 'margin', put: async () => { throw new ApiError(404, '글을 찾을 수 없어요'); } });
    await s3.open(server());
    await s3.edit(7, { body: '지워진 쪽지에 쓴 것' });
    expect(await s3.flush(7)).toEqual({ kind: 'gone' });
    expect(kv3.map.has(logKey(1, 7))).toBe(false);

    // 같은 번호의 옛 글(draft) 칸을 지워도 쪽지 사본은 남는다
    const kv4 = memoryKV();
    await keepLog(kv4, 1, 7, log);
    await draftSync({ kv: kv4, userId: 1, put: echo }).drop(7);
    expect(kv4.map.has(logKey(1, 7))).toBe(true);
  });
});
