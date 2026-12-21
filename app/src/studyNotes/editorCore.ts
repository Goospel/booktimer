// 앱 공부 필기 편집기 핵심(설계 2026-12-21 §5.4) — React 없음 · jsdom 시험 대상. NoteEditor(웹뷰)만 import한다.
import { Editor, type EditorOptions } from '@tiptap/core';

import { noteExtensions, type PhotoNotice } from './extensions';
import type { SlashSuggestion } from './web/extensions';
import { cleanMarkdown } from './web/pure';

/** 저장값 — 웹 RecallEditor.markdownOf와 같은 함수(엔티티 되돌리기 · 빈 문단 털기). */
export const noteMarkdown = (e: Editor): string => cleanMarkdown(e.getMarkdown());

/** 잠금 — update를 내지 않는다(둘째 인자 false — 기본값은 update를 내 잠그고 풀 때마다 저장이 돈다). NoteEditor는 잠금을 이것으로만 건다. */
export const setLocked = (e: Editor, locked: boolean): void => e.setEditable(!locked, false);

/**
 * 들은 말 — 빈 문단만 든 문서면 통째로 바꾸고, 아니면 끝에 새 문단. 텍스트 노드로 넣어 입력 규칙을 타지 않는다.
 * 편집 불가여도 된다(view.dispatch는 editable을 보지 않는다). 빈 말이면 아무것도 하지 않는다(빈 텍스트 노드는 ProseMirror가 던진다).
 */
export function appendParagraph(e: Editor, text: string): void {
  if (text === '') return;
  const { state } = e;
  const { doc } = state;
  const para = state.schema.nodes.paragraph.create(null, state.schema.text(text));
  // 빈 문서 = 「자식 0인 문단만」(엔터 · 웹뷰 입력으로 여럿일 수 있다 — 저장값은 ''라 위에 빈 줄이 보이기만 한다) —
  // 글자 0으로 재면 사진만 든 문단을 덮어 사진 지키기가 들은 말까지 거부한다
  let empty = true;
  doc.forEach((n) => (empty &&= n.type.name === 'paragraph' && n.childCount === 0));
  const tr = empty ? state.tr.replaceWith(0, doc.content.size, para) : state.tr.insert(doc.content.size, para);
  e.view.dispatch(tr);
}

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
