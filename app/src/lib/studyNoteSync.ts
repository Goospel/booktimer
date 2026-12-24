// 공부 필기 저장 층(설계 2026-12-21 §5.5) — 여백 쪽지의 기기 칸(draftSync)을 `note:` 칸으로 재사용한다. React 없음 · 의존 주입(시험).
// 장(page)을 이 모듈이 쥔다 — 「만드는 사이 친 글자」 · 「갱신 404 사이 친 글자」를 칸 쓰기 줄 하나로 잃지 않게.
import { ApiError, failText, NetworkError } from '../api/client';
import type { StudyNoteView } from '../api/types';
import { type SaveState, nextSaveState, savedAtLabel } from '../studyNotes/web/notes';
import { BODY_MAX, bodyBudget } from '../studyNotes/web/pure';
import { appendSpoken } from './dictation';
import { draftSync, isGone, type KV, type SaveOutcome, slotKey, type SyncDoc, type SyncPut } from './draftSync';
import { javaStrip } from './javaStrip';
import { keptBody } from './marginSave';

export const SAVE_FAIL = '필기를 저장하지 못했어요 — 잠시 뒤 다시 해 주세요';
export const OFFLINE = '인터넷에 연결되지 않았어요 — 쓴 필기는 이 기기에 남아 있고, 연결되면 저장해요';
export const BOOK_GONE = '공부 서재에서 뺀 책이에요 — 이 필기는 저장할 수 없어요';
export const THEIRS_KEPT = '다른 기기에서 바뀐 필기라 지우지 않았어요';
export const PHOTO_PASTE = '사진은 웹(컴퓨터)에서 넣을 수 있어요';
export const PHOTO_LOCKED = '사진은 웹에서 지울 수 있어요';
export const CONFLICT_TITLE = '다른 기기에서 이 필기가 바뀌었어요';
export const CONFLICT_BODY = '둘 다 남기면 그쪽 것은 새 필기로 남아요 — 한쪽만 고르면 다른 쪽 내용은 사라져요';
export const CONFLICT_RETRY = '다른 기기에서 이 필기가 바뀌었어요 — 「다시 고르기」로 남길 쪽을 골라 주세요';
export const BOTH_KEPT ='다른 기기에서 고친 것은 새 필기로 남겼어요';

export const newNoteSlotKey = (userId: number, localId: string) => `note:${userId}:new:${localId}`;
/** 새 장 칸 — at = 처음 쓴 시각(그 책의 남은 새 장 중 가장 최근을 고른다) */
export interface NewStudyNoteSlot {
  bookId: number;
  title: string;
  body: string;
  dirty: boolean;
  at: number;
}
export type NotePage = { id: number } | { localId: string };

export interface NoteApi {
  create(b: { bookId: number; title: string; body: string }): Promise<StudyNoteView>;
  update(id: number, b: { title: string; body: string; revision: number; imageAware: true }): Promise<StudyNoteView>;
  remove(id: number, revision: number): Promise<unknown>;
  get(id: number): Promise<StudyNoteView>;
}

export const noteDoc = (v: StudyNoteView): SyncDoc => ({ id: v.id, title: v.title, body: v.body, revision: v.revision });

/** draftSync put 어댑터 — imageAware는 늘 true(사진 노드를 지키는 편집기 — §5.4) · 본문은 keptBody로 되받는다(거짓 mismatch 막기). */
export const notePut =
  (update: NoteApi['update']) =>
  async (id: number, b: SyncPut): Promise<SyncDoc> => {
    const v = await update(id, { title: b.title, body: b.body, revision: b.revision, imageAware: true });
    return { ...noteDoc(v), body: keptBody(b.body, v.body) };
  };

const parse = (raw: string | null): NewStudyNoteSlot | null => (raw === null ? null : (JSON.parse(raw) as NewStudyNoteSlot));

/** 그 책의 dirty 새 장 칸 중 at이 가장 큰 것(REQ-02) — 다른 책 · 다른 사람 · dirty 아닌 칸은 고르지 않는다. */
export async function pendingNewNote(
  kv: KV,
  userId: number,
  bookId: number,
  /** 앞 화면의 떠날 때 저장이 아직 만드는 칸 — 집지 않는다 */
  held: (localId: string) => boolean = () => false,
): Promise<{ localId: string; slot: NewStudyNoteSlot } | null> {
  const prefix = newNoteSlotKey(userId, '');
  let best: { localId: string; slot: NewStudyNoteSlot } | null = null;
  for (const k of (await kv.getAllKeys()).filter((x) => x.startsWith(prefix) && !held(x.slice(prefix.length)))) {
    const slot = parse(await kv.getItem(k));
    if (slot && slot.bookId === bookId && slot.dirty && (best === null || slot.at > best.slot.at)) best = { localId: k.slice(prefix.length), slot };
  }
  return best;
}

export type NoteSaveResult =
  | { kind: 'skip' } // 보낼 것 없음 · 빈 새 장(칸만 지움) · 8000자 넘음
  | { kind: 'ok'; page: { id: number }; at: string } // 만들기 · 갱신이 섰다(mismatch 포함) — at = 이 기기 시각
  | { kind: 'emptied' } // 저장된 장을 비워 지웠다 — 이제 새 장
  | { kind: 'recreate' } // 갱신 404 — 마지막 글을 새 장 칸으로 옮겼다(다음 저장이 만든다)
  | { kind: 'theirs'; title: string; body: string } // 지우기 409 — 지우지 않고 그쪽 판을 칸에 들였다(화면이 싣는다)
  | { kind: 'conflict' } // 갱신 409 — 화면이 세 선택을 묻는다
  | { kind: 'bookGone' } // 만들기 404
  | { kind: 'offline' }
  | { kind: 'error'; status: number; cause: unknown }; // 429 · 400 · 5xx

const failed = (e: unknown): NoteSaveResult =>
  e instanceof NetworkError ? { kind: 'offline' } : { kind: 'error', status: e instanceof ApiError ? e.status : 500, cause: e };
const newLocalId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export function studyNoteSync(d: { kv: KV; userId: number; bookId: number; api: NoteApi; now?: () => number }) {
  const now = d.now ?? Date.now;
  const sync = draftSync({ kv: d.kv, userId: d.userId, put: notePut(d.api.update), prefix: 'note' });
  const idKey = (id: number) => slotKey(d.userId, id, 'note');
  let pg: NotePage = { localId: newLocalId() };
  let last = { title: '', body: '' };
  // 장 바꾸기 · 새 장 칸 쓰기는 한 줄로 — 화면은 글자마다 edit를 기다리지 않고 부른다
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(f: () => Promise<T>): Promise<T> => {
    const r = tail.then(f, f);
    tail = r.catch(() => undefined);
    return r;
  };
  const writeNew = (localId: string, s: NewStudyNoteSlot) => d.kv.setItem(newNoteSlotKey(d.userId, localId), JSON.stringify(s));
  /** 마지막 글로 새 장을 시작한다(줄 안에서 부른다) — 본문이 있을 때만 칸을 만든다 */
  const restartWithLast = async () => {
    const localId = newLocalId();
    pg = { localId };
    if (javaStrip(last.body) !== '') await writeNew(localId, { bookId: d.bookId, ...last, dirty: true, at: now() });
  };

  async function saveNew(localId: string): Promise<NoteSaveResult> {
    const key = newNoteSlotKey(d.userId, localId);
    // 읽기 · 빈 본문 판정 · 지우기를 한 줄 칸에서 — 둘로 나누면 그 사이 줄에 선 첫 글자를 지운다(리뷰 PR 1525)
    const sent = await serial(async () => {
      const s = parse(await d.kv.getItem(key));
      if (s && s.dirty && javaStrip(s.body) === '') {
        await d.kv.removeItem(key);
        return null;
      }
      return s;
    });
    if (!sent || !sent.dirty) return { kind: 'skip' };
    if (sent.body.length > BODY_MAX) return { kind: 'skip' };
    let v: StudyNoteView;
    try {
      v = await d.api.create({ bookId: d.bookId, title: sent.title, body: sent.body });
    } catch (e) {
      if (isGone(e)) return { kind: 'bookGone' };
      return failed(e);
    }
    // shortcut: 만들기 응답을 잃으면(연결 끊김 뒤 서버는 만듦) 다시 보내 장이 둘이 된다 — 여백 J6과 같은 한계, 하나를 지우면 된다
    await serial(async () => {
      const cur = parse(await d.kv.getItem(key)) ?? sent;
      const changed = cur.title !== sent.title || cur.body !== sent.body;
      await d.kv.setItem(idKey(v.id), JSON.stringify({ title: cur.title, body: cur.body, focus: null, base: v.revision, dirty: changed }));
      await d.kv.removeItem(key);
      if ('localId' in pg && pg.localId === localId) pg = { id: v.id };
    });
    return { kind: 'ok', page: { id: v.id }, at: new Date(now()).toISOString() };
  }

  async function saveId(id: number): Promise<NoteSaveResult> {
    const slot = await sync.local(id);
    if (!slot || !slot.dirty) return { kind: 'skip' };
    if (javaStrip(slot.body) === '') {
      try {
        await d.api.remove(id, slot.base);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          try {
            const v = await d.api.get(id);
            // 지우기 · 그쪽 판 받기 사이에 다시 쳤으면 덮지 않고 세 선택으로 — 검사와 덮기를 한 줄 칸에서(그 사이 친 글이 끼지 않게)
            const s = await serial(async () => {
              if (javaStrip(last.body) !== '') return null;
              const t = await sync.takeTheirs(id, noteDoc(v));
              last = { title: t.title, body: t.body };
              return t;
            });
            if (!s) return { kind: 'conflict' };
            return { kind: 'theirs', title: s.title, body: s.body };
          } catch (g) {
            if (!isGone(g)) return failed(g);
          }
        } else if (!isGone(e)) return failed(e);
      }
      await sync.drop(id);
      await serial(restartWithLast); // 지우는 사이 친 본문이 있으면 새 장으로 이어진다(웹 note-empty-body-save와 같은 규율)
      return { kind: 'emptied' };
    }
    if (slot.body.length > BODY_MAX) return { kind: 'skip' };
    const r = await sync.flush(id);
    if (r.kind === 'saved' || r.kind === 'mismatch') return { kind: 'ok', page: { id }, at: new Date(now()).toISOString() };
    if (r.kind === 'conflict') return { kind: 'conflict' };
    if (r.kind === 'offline') return { kind: 'offline' };
    if (r.kind === 'gone') {
      // draftSync.edit는 칸이 없으면 쓰지 않는다 — gone 사이 친 글자는 칸이 아니라 기억(last)에서 다시 만든다
      await sync.drop(id);
      await serial(restartWithLast);
      return { kind: 'recreate' };
    }
    return { kind: 'error', status: r.cause instanceof ApiError ? r.cause.status : 500, cause: r.cause ?? new Error(r.message) };
  }

  async function saveOnce(): Promise<NoteSaveResult> {
    const p = await serial(async () => pg); // 부른 때까지 줄에 선 edit가 끝나기를 기다린다(검토 #1)
    return 'localId' in p ? saveNew(p.localId) : saveId(p.id);
  }

  let running: Promise<NoteSaveResult> | null = null;
  let queued: Promise<NoteSaveResult> | null = null;
  const run = (): Promise<NoteSaveResult> => {
    const r = saveOnce();
    running = r;
    void r.finally(() => {
      if (running === r) running = null;
    }).catch(() => undefined);
    return r;
  };

  return {
    sync,
    page: (): NotePage => pg,
    /** 장을 바꾸고 편집기에 실을 글을 돌려준다. 'new' = 그 책의 남은 새 장 칸(책마다 하나) 또는 빈 새 장 · {id} = 그 장 칸(화면이 먼저 sync.open) */
    start: (p: NotePage | 'new'): Promise<{ title: string; body: string; dirty: boolean }> =>
      serial(async () => {
        if (p === 'new') {
          const left = await pendingNewNote(d.kv, d.userId, d.bookId, noteLeaving.holds);
          pg = { localId: left?.localId ?? newLocalId() };
          last = left ? { title: left.slot.title, body: left.slot.body } : { title: '', body: '' };
          return { ...last, dirty: !!left };
        }
        if ('localId' in p) {
          const s = parse(await d.kv.getItem(newNoteSlotKey(d.userId, p.localId)));
          pg = p;
          last = { title: s?.title ?? '', body: s?.body ?? '' };
          return { ...last, dirty: !!s?.dirty };
        }
        const s = await sync.local(p.id);
        pg = { id: p.id };
        last = { title: s?.title ?? '', body: s?.body ?? '' };
        return { ...last, dirty: !!s?.dirty };
      }),
    /** 충돌 「이 기기 것 · 둘 다」 — 그 사이 지워졌으면(gone — draftSync가 칸을 지웠다) 갱신 404처럼 마지막 글로 새 장을 시작한다 */
    async keepMine(id: number, server: SyncDoc): Promise<SaveOutcome> {
      const r = await sync.keepMine(id, server);
      if (r.kind === 'gone') await serial(restartWithLast);
      return r;
    },
    /** 이 글로 새 장을 시작한다(본문이 있으면 칸을 만든다) — 열려던 장이 지워졌을 때 못 보낸 글을 옮긴다 */
    restartWith: (title: string, body: string): Promise<void> =>
      serial(async () => {
        last = { title, body };
        await restartWithLast();
      }),
    /** 칸 쓰기 줄 — 실행되는 때의 장에 쓴다 · 마지막 글을 기억한다 */
    edit: (title: string, body: string): Promise<void> =>
      serial(async () => {
        last = { title, body };
        const p = pg;
        if ('id' in p) return sync.edit(p.id, { title, body });
        const cur = parse(await d.kv.getItem(newNoteSlotKey(d.userId, p.localId)));
        await writeNew(p.localId, { bookId: d.bookId, title, body, dirty: true, at: cur?.at ?? now() });
      }),
    /** 한 번에 하나 — 도는 중에 부르면 끝난 뒤 한 번 더 돌고(여러 번 불러도 하나) 그 결과를 준다 */
    save(): Promise<NoteSaveResult> {
      if (queued) return queued;
      if (!running) return run();
      const q = running.catch(() => undefined).then(() => {
        queued = null;
        return run();
      });
      queued = q;
      return q;
    },
  };
}

/** 저장 결과 → 상태 줄 상태. 웹 nextSaveState(사본)에 앱 몫(skip · recreate · theirs · bookGone)을 더한다. */
export function afterSave(state: SaveState, r: NoteSaveResult): SaveState {
  switch (r.kind) {
    case 'skip':
    case 'theirs':
      return state.kind === 'saving' ? { kind: 'idle' } : state; // 그사이 고쳤으면(dirty) 남긴다 — 다음 저장의 문이 열려 있게
    case 'recreate':
      return { kind: 'dirty' };
    case 'ok':
      return nextSaveState(state, { type: 'ok', at: r.at });
    case 'emptied':
      return nextSaveState(state, { type: 'emptied' });
    case 'conflict':
      return nextSaveState(state, { type: 'fail', status: 409, message: CONFLICT_TITLE });
    case 'bookGone':
      // 사본의 fail 404 갈래는 넘긴 문구를 버리고 「이 필기가 없어요 …」로 덮는다 — 직접 만든다(검토 #9)
      return { kind: 'invalid', permanent: true, message: BOOK_GONE };
    case 'offline':
      return nextSaveState(state, { type: 'fail', status: 0, message: OFFLINE });
    case 'error':
      return nextSaveState(state, { type: 'fail', status: r.status, message: failText(r.cause, SAVE_FAIL) });
  }
}

/** 아래 막대 상태 줄 — 예산 넘음 > 실패 문구 > 저장 중 · 저장됨 · 비운 장 > 남은 글자 > 없음. retry = 「다시 저장」 */
export function noteStatus(state: SaveState, body: string): { text: string; tone: 'muted' | 'error'; retry: boolean } | null {
  const budget = bodyBudget(body);
  if (budget.over) return { text: `8000자를 ${-budget.remaining}자 넘었어요 — 줄여야 저장돼요.`, tone: 'error', retry: false };
  if (state.kind === 'conflict') return { text: CONFLICT_RETRY, tone: 'error', retry: true }; // 고르는 사이 또 바뀌었다 — 사용자가 누를 때만 다시 묻는다
  if (state.kind === 'invalid') return { text: state.message, tone: 'error', retry: false };
  if (state.kind === 'error') return { text: state.message, tone: 'error', retry: true };
  if (state.kind === 'saving') return { text: '저장 중…', tone: 'muted', retry: false };
  if (state.kind === 'saved') return { text: `저장됨 · ${savedAtLabel(state.at)}`, tone: 'muted', retry: false };
  if (state.kind === 'emptied') return { text: '본문이 빈 필기는 남기지 않아요 — 이어 쓰면 새로 저장돼요', tone: 'muted', retry: false };
  if (budget.remaining < 1000) return { text: `${budget.remaining}자 남았어요.`, tone: 'muted', retry: false };
  return null;
}

/** 이어 쓰기 칩 — 서버에 없는 장 + 제목 · 본문이 빔(편집기 빔 = 본문 '') + 목록이 있을 때(웹 chipsOn과 같은 조건) */
export const chipsOn = (page: NotePage, title: string, body: string, rows: number) => 'localId' in page && title === '' && body === '' && rows > 0;

/** 들은 말 중 넣을 몫 — 남은 자리(8000 − 본문 − 새 문단 구분 2)만큼. 넣은 뒤 본문은 studyNotes/spoken.ts의 spokenMarkdown */
export function spokenPiece(body: string, spoken: string): { text: string; cut: number } {
  const room = Math.max(0, BODY_MAX - body.length - 2);
  const r = appendSpoken('', spoken, room);
  return room === 0 ? { text: '', cut: spoken.trim().length } : r;
}

/** 「둘 다 남기기」의 새 필기 몸 = 그쪽(서버) 판. 내 칸과 같은 글이면 null(응답을 잃은 저장의 거짓 409) · 그쪽 본문이 비었으면 null(만들 수 없다). */
export function copyOfStudyNote(server: StudyNoteView, mine: { title: string; body: string } | null): { bookId: number; title: string; body: string } | null {
  if (mine && javaStrip(mine.body) === server.body && javaStrip(mine.title) === (server.title ?? '')) return null;
  if (javaStrip(server.body) === '') return null;
  return { bookId: server.bookId, title: server.title ?? '', body: server.body };
}

/** 둘 다면 그쪽 판을 새 필기로 먼저 만들고, 못 만들면 덮지 않는다(keepMine을 부르지 않는다 — 칸은 dirty · 다음 저장이 다시 묻는다). */
export async function keepNoteConflict(
  which: 'mine' | 'both',
  server: StudyNoteView,
  d: {
    mine: () => Promise<{ title: string; body: string } | null>;
    create: (b: { bookId: number; title: string; body: string }) => Promise<unknown>;
    keepMine: () => Promise<SaveOutcome>;
  },
): Promise<{ ok: true; r: SaveOutcome; both: boolean } | { ok: false; cause: unknown }> {
  const copy = which === 'both' ? copyOfStudyNote(server, await d.mine()) : null;
  if (copy) {
    try {
      await d.create(copy);
    } catch (cause) {
      return { ok: false, cause };
    }
  }
  const r = await d.keepMine();
  return { ok: true, r, both: copy !== null }; // both = 사본을 만들었는가(덮기 결과와 따로)
}

/** 앞 필기 화면의 떠날 때 저장이 끝난 뒤에 다음 필기 화면이 칸을 읽는다(같은 새 장 칸을 두 화면이 만들지 않게 — PiP PR-2의 바꿔 끼우기). */
export const noteLeaving = (() => {
  let pending: Promise<unknown> = Promise.resolve();
  const held = new Set<string>();
  return {
    /** localId = 그 저장이 만드는 새 장 칸 — 끝날 때까지 start('new')가 집지 않는다 */
    add(p: Promise<unknown>, localId?: string) {
      if (localId) held.add(localId);
      const done = p.catch(() => undefined).then(() => void (localId && held.delete(localId)));
      pending = Promise.all([pending, done]);
    },
    wait: (): Promise<void> => pending.then(() => undefined),
    holds: (localId: string): boolean => held.has(localId),
  };
})();
