// 앱 공부 필기 편집기 핵심(설계 2026-12-21 §5.4) — React 없음 · jsdom 시험 대상. NoteEditor(웹뷰)만 import한다.
import { Editor, type EditorOptions } from '@tiptap/core';

import { noteExtensions, type PhotoNotice } from './extensions';
import type { SlashSuggestion } from './web/extensions';
import { cleanMarkdown } from './web/pure';

/** 저장값 — 웹 RecallEditor.markdownOf와 같은 함수(엔티티 되돌리기 · 빈 문단 털기). */
export const noteMarkdown = (e: Editor): string => cleanMarkdown(e.getMarkdown());

export function createNoteEditor(o: {
  element: HTMLElement;
  body: string;
  slash: SlashSuggestion;
  editable: boolean;
  onUpdate: (md: string) => void;
  notice: (k: PhotoNotice) => void;
  onTransaction?: () => void;
  editorProps?: EditorOptions['editorProps'];
}): Editor {
  return new Editor({
    element: o.element,
    extensions: noteExtensions(o.slash, o.notice),
    content: o.body,
    contentType: 'markdown',
    editable: o.editable,
    editorProps: { attributes: { 'aria-label': '필기 본문' }, ...o.editorProps },
    onUpdate: ({ editor }) => o.onUpdate(noteMarkdown(editor)),
    onTransaction: () => o.onTransaction?.(),
  });
}
