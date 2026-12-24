/** @jest-environment jsdom */
// 공부 필기 툴바 · 슬래시(설계 2026-12-21 §5.4 · T6) — 웹 RecallEditor의 TOOLBAR · run() · isEnabled와 같은 일.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Editor } from '@tiptap/core';

import { createNoteEditor, noteMarkdown, setLocked } from './editorCore';
import { runSlash, runTool, toolEnabled, toolOn, TOOLS } from './toolbar';

beforeEach(() => {
  document.body.innerHTML = '';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (document as any).createRange = () => ({
    setStart: () => {},
    setEnd: () => {},
    commonAncestorContainer: document.body,
    getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }),
    getClientRects: () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }),
  });
});

type Range = { from: number; to: number };
/** 그 글자가 있는 자리(글자 안) */
function posOf(e: Editor, text: string): number {
  let at = -1;
  e.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text) + 1;
  });
  if (at < 0) throw new Error(`no ${text}`);
  return at;
}
function open(body: string) {
  const seen: { range: Range | null } = { range: null };
  const element = document.createElement('div');
  document.body.appendChild(element);
  const e = createNoteEditor({
    element,
    body,
    editable: true,
    onUpdate: () => undefined,
    notice: () => undefined,
    slash: {
      char: '/',
      items: () => [{ id: 'x' }],
      render: () => ({
        onStart: (p: { range: Range }) => void (seen.range = p.range),
        onUpdate: (p: { range: Range }) => void (seen.range = p.range),
      }),
    },
  });
  return { e, seen };
}

test('필기 REQ-04 · 툴바 13개 = 웹 run()과 같은 id 집합', () => {
  const vue = readFileSync(join(__dirname, '../../../frontend/src/study/editor/RecallEditor.vue'), 'utf8');
  const run = vue.slice(vue.indexOf('function run('), vue.indexOf('function onSlashKey('));
  const webIds = [...run.matchAll(/case '([A-Za-z0-9]+)'/g)].map((m) => m[1]);
  expect(webIds.length).toBe(13); // 양성 대조 — 웹 run()을 실제로 읽었다
  expect(TOOLS.map((t) => t.id).sort()).toEqual([...webIds].sort());
  const webBar = vue.slice(vue.indexOf('const TOOLBAR'), vue.indexOf('function isOn('));
  for (const t of TOOLS) {
    expect([t.id, webBar.includes(`id: '${t.id}', label: '${t.label}'`)]).toEqual([t.id, true]);
    for (const p of t.paths) expect([t.id, webBar.includes(`'${p}'`)]).toEqual([t.id, true]);
  }
});

test('필기 REQ-04 · 들여쓰기 · 내어쓰기는 목록 안에서만 켜진다 · 되돌리기는 기록이 있을 때만', () => {
  const { e } = open('글\n\n- 하나\n- 둘');
  expect(toolEnabled(e, 'undo', false)).toBe(false); // 막 연 장 — 기록 없음
  // (웹과 같은 성질) 목록으로 끝난 장은 첫 거래에서 trailingNode가 빈 문단을 붙여 기록이 하나 생긴다 — 되돌려도 글은 같다
  e.commands.setTextSelection(1);
  expect([toolEnabled(e, 'sink', false), toolEnabled(e, 'lift', false)]).toEqual([false, false]);
  e.commands.setTextSelection(posOf(e, '둘'));
  expect([toolEnabled(e, 'sink', false), toolEnabled(e, 'lift', false)]).toEqual([true, true]);
  expect(toolEnabled(e, 'bold', false)).toBe(true);
  expect(toolEnabled(e, 'bold', true)).toBe(false); // 잠기면 다 꺼진다
  runTool(e, 'sink');
  expect(noteMarkdown(e)).toBe('글\n\n- 하나\n  - 둘');
  expect(toolEnabled(e, 'undo', false)).toBe(true);
  runTool(e, 'undo');
  expect(noteMarkdown(e)).toBe('글\n\n- 하나\n- 둘');
  expect(toolOn(e, 'bulletList')).toBe(true);
  expect(toolOn(e, 'h1')).toBe(false);
});

test('필기 REQ-04 · 체크 목록에서도 툴바 들여쓰기 · 내어쓰기가 먹는다(iPhone 소프트 키보드엔 Tab이 없다 — 리뷰 PR 1525)', () => {
  const { e } = open('- [ ] 하나\n- [ ] 둘');
  e.commands.setTextSelection(posOf(e, '둘'));
  expect(toolEnabled(e, 'sink', false)).toBe(true);
  runTool(e, 'sink');
  const sunk = noteMarkdown(e);
  expect(sunk).not.toBe('- [ ] 하나\n- [ ] 둘');
  expect(sunk).toMatch(/\n {2,}- \[ \] 둘/);
  e.commands.setTextSelection(posOf(e, '둘'));
  runTool(e, 'lift');
  expect(noteMarkdown(e)).toBe('- [ ] 하나\n- [ ] 둘');
});

test('필기 REQ-04 · 슬래시로 고른 항목은 「/검색어」를 지우고 블록을 바꾼다', () => {
  const { e, seen } = open('가나');
  e.commands.focus('end');
  e.commands.enter();
  e.commands.insertContent('/제목');
  expect(seen.range).not.toBeNull();
  runSlash(e, seen.range!, 'h1');
  e.commands.insertContent('다');
  expect(noteMarkdown(e)).toBe('가나\n\n# 다');
});

test('필기 REQ-04 · 잠긴 편집기에서 runTool · runSlash는 문서를 바꾸지 않는다', () => {
  const { e } = open('- 하나\n- 둘');
  e.commands.setTextSelection(posOf(e, '둘'));
  setLocked(e, true);
  for (const t of TOOLS) runTool(e, t.id);
  runSlash(e, { from: 1, to: 2 }, 'h1');
  expect(noteMarkdown(e)).toBe('- 하나\n- 둘');
  setLocked(e, false); // 대조군 — 풀면 된다
  runTool(e, 'sink');
  expect(noteMarkdown(e)).toBe('- 하나\n  - 둘');
});
