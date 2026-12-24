// 기기 초안 · 자동저장(v1 REQ-38 · PR-H 사양 REQ-141 · 142). 저장 안 된 제목 · 본문과 띠의 질문은 userId · 글별 칸에 둔다.
// 서버가 원본이고, 칸은 서버가 확인하기 전까지의 안전망이다. 저장 요청은 글마다 한 번에 하나(응답 뒤 그사이 바뀌었으면 칸이 dirty로 남는다).
import { ApiError, failText, margins, NetworkError } from '../api/client';
import type { CreateMargin, QuestionLog, SaveDraft, Turn } from '../api/types';
import { sameTurns } from './turns';

export interface Slot {
  title: string;
  body: string;
  /** 띠의 질문 — 이 기기에만 있다(서버에는 다음 FOLLOW의 focus로만 간다) */
  focus: string | null;
  /** 칸이 기대는 서버 판 */
  base: number;
  /** 서버에 아직 안 간 제목 · 본문이 있다 */
  dirty: boolean;
  /** 쪽지의 보낸 차례(여백 채팅). 없음 = 옛 칸 — body가 글 전체 · 있으면 body = 아직 안 보낸 입력칸 글(unsent) */
  turns?: Turn[];
}

/** AsyncStorage 꼴 — 테스트는 Map 가짜를 넣는다. */
export interface KV {
  getItem(k: string): Promise<string | null>;
  setItem(k: string, v: string): Promise<void>;
  removeItem(k: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
}

export type SaveOutcome =
  | { kind: 'saved'; revision: number }
  | { kind: 'mismatch'; revision: number } // 응답 본문 ≠ 보낸 본문 — 칸을 지우지 않고 알린다
  | { kind: 'conflict' } // 409
  | { kind: 'gone' } // 404 — 칸을 버렸다
  | { kind: 'offline' } // 연결 없음 — 칸에 남는다
  | { kind: 'error'; message: string; cause?: unknown }; // cause = 원래 오류(AI 보내기가 다시 던져 문구를 고른다)

/** 칸이 기대는 서버 글 — 옛 글(DraftView)은 그대로, 쪽지는 화면이 title = 옮긴 문장 · body = 생각으로 옮겨 넣는다. */
export interface SyncDoc {
  id: number;
  title: string | null;
  body: string;
  revision: number;
  /** 쪽지 차례(선택) — 있으면 칸에 싣는다 · body = unsent */
  turns?: Turn[];
}

/** 칸 저장 PUT 몸 — 차례가 든 칸만 turns를 싣는다(옛 칸 · 옛 글은 키가 없다). */
export type SyncPut = SaveDraft & { turns?: Turn[] };

export const AUTOSAVE_MS = 1_500;
/** 기기 칸 접두어 넷(J80) — 옛 글 `draft:` · 여백 쪽지 `margin:` · 블로그 초안 `blog:` · 공부 필기 `note:`. 로그아웃 · 탈퇴는 넷을 다 센다 · 지운다. */
export const SLOT_PREFIXES = ['draft', 'margin', 'blog', 'note'] as const;
export type SlotPrefix = (typeof SLOT_PREFIXES)[number];
/** 지우기만 넓힌다 — 측정 칸 `timer:{uid}:state`(마지막 대시보드 · T2 원장 — 타이머 오프라인 REQ-364). 글 수 세기(pendingAll)는 글 칸만 */
const CLEAR_PREFIXES = [...SLOT_PREFIXES, 'timer'] as const;

export const slotKey = (userId: number, id: number, prefix: SlotPrefix = 'draft') => `${prefix}:${userId}:${id}`;

const fromServer = (d: SyncDoc, focus: string | null): Slot => ({
  title: d.title ?? '',
  body: d.body,
  ...(d.turns !== undefined && { turns: d.turns }),
  focus,
  base: d.revision,
  dirty: false,
});

const userKeys = async (kv: KV, userId: number, prefixes: readonly string[]) =>
  (await kv.getAllKeys()).filter((k) => prefixes.some((x) => k.startsWith(`${x}:${userId}:`)));

async function countDirty(kv: KV, keys: readonly string[]): Promise<number> {
  const slots = await Promise.all(keys.map((k) => kv.getItem(k)));
  return slots.filter((raw) => raw !== null && (JSON.parse(raw) as { dirty?: boolean }).dirty === true).length;
}

/** 이 userId의 미전송 칸 수 — 네 접두어 합(로그아웃 · 탈퇴 확인 — J80). */
export async function pendingAll(kv: KV, userId: number): Promise<number> {
  return countDirty(kv, await userKeys(kv, userId, SLOT_PREFIXES));
}

/** 이 userId의 칸 전부 — 네 접두어 + 측정 칸(로그아웃 · 탈퇴 — J80 · REQ-364). */
export async function clearAll(kv: KV, userId: number): Promise<void> {
  await Promise.all((await userKeys(kv, userId, CLEAR_PREFIXES)).map((k) => kv.removeItem(k)));
}

/** 첫 저장 전 새 쪽지 칸(J80) — 로컬 무작위 id라 같은 책 새 쪽지 둘을 오프라인에서 써도 칸이 겹치지 않는다. */
export const newNoteKey = (userId: number, localId: string) => `margin:${userId}:new:${localId}`;

/** 새 쪽지 칸의 최소 필드(J99 ③) — pendingAll이 dirty를 세고 sendNewNotes가 앞의 셋을 보낸다. 그 밖의 필드는 화면 몫. */
export interface NewNoteSlot {
  bookId: number | null;
  quote: string | null;
  text: string;
  dirty: boolean;
  /** 차례가 든 새 쪽지(여백 채팅) — text = 이은 글 · unsent = 입력칸 글. 없으면 옛 새 쪽지 칸 */
  turns?: Turn[];
  unsent?: string;
}

/** 새 쪽지 칸을 만들고 로컬 id를 돌려준다. 칸 안에 bookId(책 없는 쪽지면 null)를 둔다 — 앱이 꺼져도 어느 책 쪽지인지 남게. */
export async function startNewNote<T extends NewNoteSlot>(kv: KV, userId: number, slot: T): Promise<string> {
  const localId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  await kv.setItem(newNoteKey(userId, localId), JSON.stringify(slot));
  return localId;
}

/**
 * 첫 POST가 돌아오면 새 쪽지 칸을 id 칸(`margin:${userId}:${storyId}`)으로 옮긴다 — Slot 꼴로(title = 옮긴 문장 · body = 생각 · 판 0 · dirty).
 * 원형을 복사하면 takeTheirs 전에 앱이 죽었을 때 open이 title · body 없는 칸을 돌려줘 그 쪽지가 열 때마다 깨진다(A1 리뷰 10).
 */
export async function adoptNewNote(kv: KV, userId: number, localId: string, storyId: number): Promise<void> {
  const raw = await kv.getItem(newNoteKey(userId, localId));
  if (raw !== null) {
    const n = JSON.parse(raw) as NewNoteSlot & { focus?: string | null };
    const body = n.turns === undefined ? { body: n.text } : { body: n.unsent ?? '', turns: n.turns }; // 차례가 든 칸이면 body = 입력칸 글(REQ-723)
    const slot: Slot = { title: n.quote ?? '', ...body, focus: n.focus ?? null, base: 0, dirty: true };
    await kv.setItem(slotKey(userId, storyId, 'margin'), JSON.stringify(slot));
  }
  await kv.removeItem(newNoteKey(userId, localId));
}

/**
 * 앱이 꺼져 남은 dirty 새 쪽지 칸을 보낸다(J100 — 앱이 켜질 때 draftMigrate 다음). 옮긴 문장 · 생각이 다 비었으면 지우기만,
 * 아니면 POST해 서버가 받은 뒤 칸을 지운다. 실패(연결 · 5xx · 401 · 429 · 404 — 칸의 책이 그사이 지워짐)는 칸을 남긴다.
 * keys를 넘기면 그 키만 본다 — 앱 시작이 옮기기 전에 뜬 스냅숏이라 그 뒤 화면이 만든 칸은 보내지 않는다(A1 리뷰 9).
 * ponytail: 응답을 잃은 POST를 다시 보내면 쪽지가 둘이 된다(J6과 같은 한계 — 하나를 지우면 된다).
 */
export async function sendNewNotes(
  kv: KV,
  userId: number,
  create: (b: CreateMargin) => Promise<unknown> = margins.add,
  keys?: readonly string[],
): Promise<void> {
  const prefix = newNoteKey(userId, '');
  for (const key of (keys ?? (await kv.getAllKeys())).filter((k) => k.startsWith(prefix))) {
    const raw = await kv.getItem(key);
    if (raw === null) continue;
    const s = JSON.parse(raw) as NewNoteSlot;
    if (!s.dirty) continue;
    if ((s.quote ?? '').trim() === '' && s.text.trim() === '') {
      await kv.removeItem(key);
      continue;
    }
    try {
      await create({ bookId: s.bookId, quote: s.quote, text: s.text, ...(s.turns !== undefined && { turns: s.turns, unsent: s.unsent ?? '' }) }); // 차례째(REQ-723)
      await kv.removeItem(key);
    } catch {
      // 칸을 남긴다 — 다음에 켜질 때 다시(로그아웃 · 탈퇴 확인이 미전송으로 센다)
    }
  }
}

/** 404 = 「이미 없다」는 서버의 확답 — 지운 것으로 친다(설계 §5.11 R1). 목록 지우기 · 떠날 때 지우기 · 저장이 같은 정의를 쓴다. */
export const isGone = (e: unknown): boolean => e instanceof ApiError && e.status === 404;

/**
 * 목록에서 쪽지 지우기 — 서버가 지운 뒤 그 쪽지 칸도 지운다(남으면 로그아웃 · 탈퇴 확인이 거짓 미전송을 센다 — A1 리뷰 8).
 * 404면 지운 것으로 친다(isGone — 재리뷰 E). 그 밖의 실패는 던진다.
 */
export async function deleteNote(kv: KV, userId: number | null, id: number, del: (id: number) => Promise<unknown> = margins.delete): Promise<void> {
  try {
    await del(id);
  } catch (e) {
    if (!isGone(e)) throw e;
  }
  if (userId !== null) {
    await kv.removeItem(slotKey(userId, id, 'margin'));
    await kv.removeItem(logKey(userId, id)); // 질문 기록 사본도(REQ-754)
  }
}

/** 질문 기록 사본 키 — 오프라인으로 연 쪽지가 올빼미 차례 · 「답 N」 · 답 참조를 지키게(REQ-754). 서버가 주인이고 보내지 않는다.
 *  칸과 다른 키라 글자마다 쓰는 칸이 커지지 않는다 · margin 접두어 아래라 clearAll이 함께 지우고 dirty가 없어 pendingAll이 세지 않는다 */
export const logKey = (userId: number, id: number, prefix: SlotPrefix = 'margin') => `${prefix}:${userId}:log:${id}`;
export const keepLog = (kv: KV, userId: number, id: number, log: QuestionLog) => kv.setItem(logKey(userId, id), JSON.stringify(log));
/** 기기의 사본 — 없거나 · 깨진 JSON이거나 · rounds가 배열이 아니면 null */
export async function deviceLog(kv: KV, userId: number, id: number): Promise<QuestionLog | null> {
  const raw = await kv.getItem(logKey(userId, id));
  if (raw === null) return null;
  try {
    const log = JSON.parse(raw) as QuestionLog | null;
    return Array.isArray(log?.rounds) ? log : null;
  } catch {
    return null;
  }
}

export function draftSync(p: { kv: KV; userId: number; put: (id: number, b: SyncPut) => Promise<SyncDoc>; prefix?: SlotPrefix }) {
  const kind = p.prefix ?? 'draft';
  const key = (id: number) => slotKey(p.userId, id, kind);
  const read = async (id: number): Promise<Slot | null> => {
    const raw = await p.kv.getItem(key(id));
    return raw === null ? null : (JSON.parse(raw) as Slot);
  };
  const write = (id: number, s: Slot) => p.kv.setItem(key(id), JSON.stringify(s));
  const chain = new Map<number, Promise<SaveOutcome>>();
  // 칸 읽고 쓰기는 한 줄로 세운다 — 화면은 글자마다 edit를 기다리지 않고 부른다(엇갈리면 앞 편집이 사라진다). 네트워크는 줄 밖이다.
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(f: () => Promise<T>): Promise<T> => {
    const r = tail.then(f, f);
    tail = r.catch(() => undefined);
    return r;
  };

  async function flushOnce(id: number, exported: boolean): Promise<SaveOutcome> {
    const sent = await serial(() => read(id));
    if (sent === null) return { kind: 'error', message: '쪽지를 저장하지 못했어요 — 잠시 뒤 다시 해 주세요' };
    if (!sent.dirty && !exported) return { kind: 'saved', revision: sent.base };
    let res: SyncDoc;
    try {
      const b: SyncPut = { title: sent.title, body: sent.body, revision: sent.base, ...(sent.turns !== undefined && { turns: sent.turns }) };
      res = await p.put(id, exported ? { ...b, exported } : b);
    } catch (e) {
      if (e instanceof NetworkError) return { kind: 'offline' };
      if (e instanceof ApiError && e.status === 409) return { kind: 'conflict' };
      if (isGone(e)) {
        await serial(async () => {
          await p.kv.removeItem(key(id));
          await p.kv.removeItem(logKey(p.userId, id, kind)); // 질문 기록 사본도(REQ-754) — 종류 접두어라 옛 글 · 블로그는 없는 키를 지울 뿐
        });
        return { kind: 'gone' };
      }
      return { kind: 'error', message: failText(e, '쪽지를 저장하지 못했어요 — 잠시 뒤 다시 해 주세요'), cause: e };
    }
    // 보낸 칸에 차례가 없으면 차례는 대조하지 않는다(옛 칸 · PR-2만 실린 앱 — REQ-722)
    const mismatch = res.body !== sent.body || (sent.turns !== undefined && !sameTurns(res.turns, sent.turns));
    await serial(async () => {
      const now = (await read(id)) ?? sent; // 요청 중에 더 쓴 것이 있으면 칸은 dirty로 남는다
      // 차례는 저장소에서 따로 읽은 객체라 구조로 비교한다(동일성이면 늘 dirty)
      await write(id, { ...now, base: res.revision, dirty: mismatch || now.title !== sent.title || now.body !== sent.body || !sameTurns(now.turns, sent.turns) });
    });
    return mismatch ? { kind: 'mismatch', revision: res.revision } : { kind: 'saved', revision: res.revision };
  }

  const api = {
    /** 칸이 dirty면 칸(서버보다 앞), 아니면 서버 글 + 칸의 띠 질문. */
    open: (server: SyncDoc): Promise<Slot> =>
      serial(async () => {
        const slot = await read(server.id);
        if (slot?.dirty) return slot;
        const next = fromServer(server, slot?.focus ?? null);
        await write(server.id, next);
        return next;
      }),
    /** 서버 글 없이 칸을 그대로 읽는다(바꾸지 않는다) — 오프라인으로 여는 쪽지(REQ-392). 없으면 null. */
    local: (id: number): Promise<Slot | null> => serial(() => read(id)),
    /** 칸에 즉시 — 제목 · 본문 · 차례가 바뀌면 dirty, 띠 질문만이면 dirty가 아니다. */
    edit: (id: number, patch: Partial<Pick<Slot, 'title' | 'body' | 'focus' | 'turns'>>): Promise<void> =>
      serial(async () => {
        const slot = await read(id);
        if (slot === null) return;
        const text = patch.title !== undefined || patch.body !== undefined || patch.turns !== undefined;
        await write(id, { ...slot, ...patch, dirty: slot.dirty || text });
      }),
    /** 저장 비우기 — 글마다 한 번에 하나. exported면 고친 것이 없어도 보낸다(공유 시트 sharedAction — REQ-37). */
    flush(id: number, opts: { exported?: boolean } = {}): Promise<SaveOutcome> {
      const next = (chain.get(id) ?? Promise.resolve()).catch(() => undefined).then(() => flushOnce(id, !!opts.exported));
      chain.set(id, next);
      return next;
    },
    /** 409 「이 기기 것 유지」 — 서버 판에 기대어 이 기기 글을 다시 보낸다. */
    async keepMine(id: number, server: SyncDoc): Promise<SaveOutcome> {
      await serial(async () => {
        const slot = (await read(id)) ?? fromServer(server, null);
        await write(id, { ...slot, base: server.revision, dirty: true });
      });
      return api.flush(id);
    },
    /** 409 「그쪽 불러오기」 — 칸을 서버 글로(띠 질문은 남긴다). */
    takeTheirs: (id: number, server: SyncDoc): Promise<Slot> =>
      serial(async () => {
        const next = fromServer(server, (await read(id))?.focus ?? null);
        await write(id, next);
        return next;
      }),
    drop: (id: number) =>
      serial(async () => {
        await p.kv.removeItem(key(id));
        await p.kv.removeItem(logKey(p.userId, id, kind)); // 질문 기록 사본도(REQ-754)
      }),
    // 미전송 수 · 전부 지우기는 접두어 셋을 함께 보는 pendingAll · clearAll(J80).
  };
  return api;
}

/** 나갈 때 지울 빈 글 — 받은 질문이 있으면 원가가 든 글이라 남긴다(REQ-142). */
export function shouldDiscard(d: { title: string; body: string; rounds: number }): boolean {
  return d.title.trim() === '' && d.body.trim() === '' && d.rounds === 0;
}

/** 저장 결과 → AI 보내기의 revision. 저장이 안 됐으면 던진다 — 그때 POST하지 않는다(REQ-36). */
export function revisionOrThrow(o: SaveOutcome | null): { revision: number } {
  if (o?.kind === 'saved' || o?.kind === 'mismatch') return { revision: o.revision };
  if (o?.kind === 'offline') throw new NetworkError();
  if (o?.kind === 'error') throw o.cause ?? new Error(o.message); // 원래 오류 그대로 — 서버 문구가 없으면 저장 실패 문구가 된다
  if (o?.kind === 'conflict') throw new ApiError(409, '다른 기기에서 이 쪽지가 바뀌었어요 — 그쪽을 불러와 주세요');
  throw new Error('not saved');
}
