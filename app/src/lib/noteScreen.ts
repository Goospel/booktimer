// 공부 필기 화면 제어기(설계 2026-12-21 §5.7 · 검토 #4) — 열기 · 편집 · 즉시 저장 · 장 바꾸기 · 충돌 · 들은 말의 순서가 전부 여기 있다.
// 화면은 상태를 그리고 사건을 넘기기만 한다(React · RN import 0 — 타입만). 시계 · 타이머 · 편집기 · 받아쓰기는 주입(시험).
import type { AppStateStatus } from 'react-native';

import { failText } from '../api/client';
import type { StudyBook, StudyNoteList, StudyNoteRow, StudyNoteView } from '../api/types';
import { spokenMarkdown } from '../studyNotes/spoken';
import { nextSaveState, type SaveState } from '../studyNotes/web/notes';
import { AUTOSAVE_MS, isGone } from './draftSync';
import { readNote } from './marginSave';
import {
  afterSave,
  BOOK_GONE,
  BOTH_KEPT,
  chipsOn,
  CONFLICT_TITLE,
  keepNoteConflict,
  type NoteApi,
  type NotePage,
  noteDoc,
  noteLeaving,
  type NoteSaveResult,
  noteStatus,
  OFFLINE,
  SAVE_FAIL,
  spokenPiece,
  THEIRS_KEPT,
  type studyNoteSync,
} from './studyNoteSync';

export const NOTE_GONE = '이 필기가 없어요 — 다른 곳에서 지워졌을 수 있어요.';
export const NOTE_GONE_KEPT = '이 필기는 다른 곳에서 지워졌어요 — 이 기기에서 못 보낸 글을 새 필기로 옮겼어요.';
export const LOAD_FAIL = '필기를 불러오지 못했어요 — 새 필기로 열었어요';
/** 앞 화면의 떠날 때 저장을 기다리는 상한 — 걸린 연결에 화면이 멈춰 있지 않게(넘기면 그 저장과 새 장 만들기가 겹칠 수 있다 · 원장 관찰) */
export const LEAVE_WAIT_MS = 5000;
export const spokenCut = (n: number) => `글자 수 한도를 넘어 들은 말 끝 ${n}자는 넣지 못했어요`;

export interface EditorPort {
  load(key: number, title: string, body: string): void;
  append(text: string): void;
  blur(): void;
}
export interface NoteUi {
  /** 열기 전 · 장 바꾸는 중 · 충돌 창 · 서재에서 뺀 책(듣는 중은 화면이 더한다) */
  locked: boolean;
  state: SaveState;
  page: NotePage;
  notice: string | null;
  book: StudyBook | null;
  rows: StudyNoteRow[];
  chips: boolean;
  status: ReturnType<typeof noteStatus>;
}

type Answer = 'both' | 'mine' | 'theirs';

export function noteScreen(d: {
  bookId: number;
  noteId: number | null;
  ns: ReturnType<typeof studyNoteSync>;
  api: NoteApi & { list(bookId: number): Promise<StudyNoteList> };
  shelf: () => Promise<{ books: StudyBook[] }>;
  editor: () => EditorPort | null;
  /** 받아쓰기 commitNow — 들은 말을 지금 spoken()으로 넣게 한다(넣을 게 없으면 아무것도 안 함) */
  commitNow: () => void;
  ask: (server: StudyNoteView) => Promise<Answer>;
  ui: (patch: Partial<NoteUi>) => void;
  now?: () => number;
  schedule?: (fn: () => void, ms: number) => () => void;
  lockAckMs?: number;
  /** 개발 로그(저장 결과) — 화면이 __DEV__에서만 넘긴다 */
  log?: (kind: NoteSaveResult['kind']) => void;
}) {
  const now = d.now ?? Date.now;
  const schedule =
    d.schedule ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    });
  let key = 0;
  let latest = { title: '', body: '' };
  let state: SaveState = { kind: 'idle' };
  let rows: StudyNoteRow[] = [];
  let ready = false;
  let opened = false;
  let switching = false;
  let conflictOpen = false;
  let bookGone = false;
  /** 잠금 확인 뒤 장을 싣기까지 — 늦은 onChange는 버리고 들은 말은 실은 뒤 새 장에 넣는다 */
  let moving = false;
  let held: string[] = [];
  let cancelSave: (() => void) | null = null;
  let ack: (() => void) | null = null;

  const push = () =>
    d.ui({
      locked: !opened || switching || conflictOpen || bookGone,
      state,
      page: d.ns.page(),
      chips: chipsOn(d.ns.page(), latest.title, latest.body, rows.length),
      status: noteStatus(state, latest.body),
    });
  const set = (s: SaveState) => {
    state = s;
    push();
  };
  const load = () => {
    if (ready && opened) d.editor()?.load(++key, latest.title, latest.body);
  };
  const later = () => {
    cancelSave?.();
    cancelSave = schedule(() => {
      cancelSave = null;
      void saveNow();
    }, AUTOSAVE_MS);
  };
  /** 칸에 쓰고(줄에 선다 — 기다리지 않는다) 상태 edit · 1.5초 뒤 저장 */
  const edited = (title: string, body: string) => {
    latest = { title, body };
    void d.ns.edit(title, body);
    set(nextSaveState(state, { type: 'edit' }));
    if (state.kind === 'dirty') later();
  };

  /** 장을 열어 latest · 상태를 맞춘다(편집기 싣기는 부르는 쪽). 돌려주는 값 = 안내 */
  async function openTarget(t: { id: number } | 'new'): Promise<string | null> {
    let notice: string | null = null;
    let got: { title: string; body: string; dirty: boolean };
    if (t === 'new') got = await d.ns.start('new');
    else {
      let left = null as { title: string; body: string; dirty: boolean } | null; // 단언 — 닫개 안 대입을 TS가 null로 좁히지 않게
      try {
        const v = await readNote(
          () => d.api.get(t.id),
          async () => {
            left = await d.ns.sync.local(t.id); // 지우기 전에 — 못 보낸 글이면 새 장으로 옮긴다
            await d.ns.sync.drop(t.id);
          },
        );
        if (v) {
          await d.ns.sync.open(noteDoc(v));
          got = await d.ns.start({ id: t.id });
        } else if (await d.ns.sync.local(t.id)) {
          got = await d.ns.start({ id: t.id });
          notice = OFFLINE;
        } else {
          got = await d.ns.start('new');
          notice = LOAD_FAIL;
        }
      } catch (e) {
        const kept = left;
        if (isGone(e) && kept?.dirty && kept.body.trim() !== '') {
          await d.ns.restartWith(kept.title, kept.body);
          got = { title: kept.title, body: kept.body, dirty: true };
          notice = NOTE_GONE_KEPT;
        } else {
          got = await d.ns.start('new');
          notice = isGone(e) ? NOTE_GONE : LOAD_FAIL;
        }
      }
    }
    latest = { title: got.title, body: got.body };
    if (!bookGone) state = got.dirty ? { kind: 'dirty' } : { kind: 'idle' };
    if (state.kind === 'dirty') later();
    return notice;
  }

  /** 저장 결과를 상태로 — 충돌이면 창(한 번만)을 띄우고 기다리지 않는다 */
  function settle(r: NoteSaveResult): NoteSaveResult {
    d.log?.(r.kind);
    if (r.kind === 'bookGone') bookGone = true;
    if (r.kind === 'theirs') {
      latest = { title: r.title, body: r.body };
      load();
      d.ui({ notice: THEIRS_KEPT });
    }
    set(afterSave(state, r));
    if (r.kind === 'recreate' || (r.kind === 'ok' && state.kind === 'dirty')) later();
    if (r.kind === 'conflict') void conflict();
    return r;
  }

  /** 문(flush 판정)을 지나면 보낸다 — 충돌 · 429 · 404 잠금은 다시 보내지 않는다(칸은 남는다) */
  async function saveNow(): Promise<NoteSaveResult | null> {
    cancelSave?.();
    cancelSave = null;
    const s = nextSaveState(state, { type: 'flush' });
    if (s.kind !== 'saving') return null;
    set(s);
    const was = d.ns.page();
    const r = await d.ns.save();
    if (r.kind === 'emptied' && 'id' in was) {
      rows = rows.filter((x) => x.id !== was.id); // 지운 장은 이어 쓰기 칩 · 목록에서도 뺀다
      d.ui({ rows });
    }
    return settle(r);
  }

  function spoken(text: string): void {
    if (moving) return void held.push(text);
    const { text: piece, cut } = spokenPiece(latest.body, text);
    if (piece !== '') {
      edited(latest.title, spokenMarkdown(latest.body, piece)); // 편집기 답을 기다리지 않는다 — 떠날 때 · 백그라운드엔 답이 안 온다
      d.editor()?.append(piece);
    }
    if (cut > 0) d.ui({ notice: spokenCut(cut) });
  }

  async function conflict(): Promise<void> {
    const p = d.ns.page();
    if (conflictOpen || !('id' in p)) return;
    conflictOpen = true;
    push();
    try {
      let server: StudyNoteView;
      try {
        server = await d.api.get(p.id);
      } catch (e) {
        if (!isGone(e)) return set({ kind: 'error', message: failText(e, SAVE_FAIL) });
        // 그사이 지워졌다 — 저장 층이 마지막 글로 새 장을 만든다(갱신 404와 같은 길)
        state = { kind: 'saving' };
        settle(await d.ns.save());
        return;
      }
      const which = await d.ask(server);
      if (which === 'theirs') {
        await d.ns.sync.takeTheirs(p.id, noteDoc(server));
        const got = await d.ns.start({ id: p.id });
        latest = { title: got.title, body: got.body };
        load();
        return set({ kind: 'idle' });
      }
      const res = await keepNoteConflict(which, server, {
        mine: async () => {
          const s = await d.ns.sync.local(p.id);
          return s && { title: s.title, body: s.body };
        },
        create: (b) => d.api.create(b),
        keepMine: () => d.ns.keepMine(p.id, noteDoc(server)),
      });
      if (!res.ok) return set({ kind: 'error', message: failText(res.cause, SAVE_FAIL) });
      const r = res.r;
      if (r.kind === 'saved' || r.kind === 'mismatch') {
        set({ kind: 'saved', at: new Date(now()).toISOString() });
        if (res.both) d.ui({ notice: BOTH_KEPT });
      } else if (r.kind === 'gone') {
        // 고르는 사이 지워졌다 — 저장 층이 마지막 글로 새 장 칸을 만들었다(갱신 404와 같은 길). 다음 저장이 만든다
        if (res.both) d.ui({ notice: BOTH_KEPT });
        state = { kind: 'saving' };
        settle({ kind: 'recreate' });
      } else if (r.kind === 'conflict') {
        // 고르는 사이 또 바뀌었다 — 다시 묻지 않고 멈춘다(자동으로 되묻는 고리를 만들지 않는다). 칸은 dirty — 다시 열면 그때 묻는다
        set({ kind: 'conflict', message: CONFLICT_TITLE });
      } else
        set(afterSave({ kind: 'saving' }, r.kind === 'offline' ? { kind: 'offline' } : { kind: 'error', status: 500, cause: r.cause ?? new Error(r.message) }));
    } finally {
      conflictOpen = false;
      push();
    }
  }

  return {
    async mount(): Promise<void> {
      await new Promise<void>((resolve) => {
        const stop = schedule(resolve, LEAVE_WAIT_MS);
        void noteLeaving.wait().then(() => {
          stop();
          resolve();
        });
      });
      const [shelf, list] = await Promise.allSettled([d.shelf(), d.api.list(d.bookId)]);
      const book = shelf.status === 'fulfilled' ? (shelf.value.books.find((b) => b.id === d.bookId) ?? null) : null;
      if (shelf.status === 'fulfilled' && !book) {
        bookGone = true;
        state = { kind: 'invalid', permanent: true, message: BOOK_GONE };
      }
      rows = list.status === 'fulfilled' ? list.value.notes : [];
      const notice = await openTarget(d.noteId === null ? 'new' : { id: d.noteId });
      opened = true;
      d.ui({ book, rows, notice });
      push();
      load();
    },
    /** onReady — 올 때마다 최신 글로 싣는다(웹뷰가 죽었다 다시 뜸) */
    ready(): void {
      ready = true;
      load();
    },
    /** onLocked — 기다리던 잠금 확인을 푼다 */
    locked(): void {
      ack?.();
    },
    /** 'echo' = 앞 장의 늦은 편집 · 같은 글(잠금 · 들은 말의 메아리) · 장을 싣는 중 — 화면은 'edit'에만 안내를 걷는다 */
    change(k: number, title: string, body: string): 'echo' | 'edit' {
      if (k !== key || moving) return 'echo';
      if (title === latest.title && body === latest.body) return 'echo';
      edited(title, body);
      d.ui({ notice: null });
      return 'edit';
    },
    spoken,
    async open(target: { id: number } | 'new'): Promise<void> {
      if (switching || conflictOpen) return;
      d.commitNow(); // 듣던 말은 앞 장에 넣어 함께 보낸다
      switching = true;
      push();
      // 잠금 확인을 기다린다 — 잠기기 직전에 친 글자의 onChange가 그보다 먼저 닿는다. 시간 상한은 웹뷰가 죽었을 때의 출구
      await new Promise<void>((resolve) => {
        const stop = schedule(() => done(), d.lockAckMs ?? 300);
        const done = () => {
          ack = null;
          stop();
          resolve();
        };
        ack = done;
      });
      moving = true;
      try {
        const r = await saveNow();
        if (r?.kind !== 'conflict') {
          const notice = await openTarget(target);
          d.ui({ notice });
          load();
        }
      } finally {
        moving = false;
        switching = false;
        push();
        for (const t of held.splice(0)) spoken(t);
      }
    },
    saveNow: async (): Promise<void> => void (await saveNow()),
    /** 「다시 고르기」 단추만 — 자동저장 · 백그라운드 · 장 바꾸기의 저장은 충돌을 다시 묻지 않는다(지금 장이 아닌 창이 뜬다 — 재리뷰) */
    rechoose(): void {
      if (state.kind === 'conflict') void conflict();
    },
    /** 목록 시트를 열 때마다 다시 — 실패면 던진다(시트가 말한다) */
    async refreshRows(): Promise<StudyNoteRow[]> {
      rows = (await d.api.list(d.bookId)).notes;
      d.ui({ rows });
      push();
      return rows;
    },
    appState(s: AppStateStatus): void {
      if (s === 'background') {
        d.commitNow();
        void saveNow();
      } else if (s === 'active' && (state.kind === 'dirty' || state.kind === 'error')) void saveNow();
    },
    /** 화면 정리 — 들은 말 먼저, 문을 지나면 noteLeaving에 줄 세운다(다음 필기 화면이 이 저장 뒤에 칸을 읽는다) */
    leave(): void {
      d.commitNow();
      cancelSave?.();
      cancelSave = null;
      const p = d.ns.page();
      // 새 장이면 그 칸을 쥔다 — 저장이 끝나기 전엔 다음 화면이 같은 칸을 집어 한 번 더 만들지 않게(대기 상한 5초를 넘겨도)
      if (nextSaveState(state, { type: 'flush' }).kind === 'saving') noteLeaving.add(d.ns.save(), 'localId' in p ? p.localId : undefined);
    },
  };
}
