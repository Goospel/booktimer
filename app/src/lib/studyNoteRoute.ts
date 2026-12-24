// 공부 필기 화면 주소(설계 2026-12-21 §5.7) — `/notes/<책 id>` = 새 장 · `?note=<id>` = 그 장.

export const studyNoteHref = (bookId: number, noteId?: number): string => `/notes/${bookId}${noteId === undefined ? '' : `?note=${noteId}`}`;

const id = (v: string | string[] | undefined): number | null => (typeof v === 'string' && /^[1-9]\d*$/.test(v) ? Number(v) : null);

/** 양의 정수만 — 아니면 null(책이 null이면 화면은 「필기를 열 수 없어요」만). */
export function studyNoteRoute(p: { bookId?: string | string[]; note?: string | string[] }): { bookId: number | null; noteId: number | null } {
  const bookId = id(p.bookId);
  return { bookId, noteId: bookId === null ? null : id(p.note) };
}
