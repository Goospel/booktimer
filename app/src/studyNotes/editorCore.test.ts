/** @jest-environment jsdom */
// 공부 필기 편집기 핵심(설계 2026-12-21 §5.4 · T6) — 진짜 Tiptap을 jsdom에 띄운다(웹 RecallEditor.test와 같은 꼴).
import type { Editor } from '@tiptap/core';

import { appendParagraph, createNoteEditor, noteMarkdown, setLocked } from './editorCore';
import { spokenMarkdown } from './spoken';

// ProseMirror는 좌표를 재려고 Range를 만든다 — jsdom엔 구현이 없다.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).ClipboardEvent ??= class extends Event { clipboardData = null; };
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

const IMG = (n: number) => `![](/api/study/notes/images/${n})`;
const SLASH_OFF = { char: '/', items: () => [] };

function open(body: string, editable = true) {
  const updates: string[] = [];
  const notices: string[] = [];
  const element = document.createElement('div');
  document.body.appendChild(element);
  const e = createNoteEditor({ element, body, slash: SLASH_OFF, editable, onUpdate: (md) => updates.push(md), notice: (n) => notices.push(n) });
  return { e, updates, notices };
}
const photos = (e: Editor) => {
  let n = 0;
  e.state.doc.descendants((node) => {
    if (node.type.name === 'noteImage') n += 1;
  });
  return n;
};

test('필기 REQ-04 · 왕복: 제목 · 목록(중첩) · 할 일 · 굵게 · 밑줄 · 형광 · 인용 · 구분선이 그대로 돌아온다', () => {
  const SAMPLE = '# 제목\n\n- 하나\n  - 둘\n\n- [ ] 할 일\n\n**굵게** ++밑줄++ ==형광==\n\n> 인용\n\n---';
  expect(noteMarkdown(open(SAMPLE).e)).toBe(SAMPLE);
});

test('필기 REQ-04 · 옛 평문 줄바꿈(줄1\\n줄2)은 한 문단 안 줄바꿈으로 열린다', () => {
  const { e } = open('줄1\n줄2');
  expect(e.state.doc.childCount).toBe(1);
  expect(e.state.doc.firstChild!.type.name).toBe('paragraph');
  expect(e.state.doc.firstChild!.textContent).toContain('줄1');
  expect(e.state.doc.firstChild!.textContent).toContain('줄2');
});

test('필기 REQ-04 · 열기만 해서는 onUpdate가 나지 않는다', () => {
  expect(open('# 제목\n\n글').updates).toEqual([]);
});

test('필기 REQ-04 · 잠그고 풀기는 onUpdate를 내지 않는다', () => {
  const { e, updates } = open('글');
  setLocked(e, true);
  expect(e.isEditable).toBe(false);
  setLocked(e, false);
  expect(e.isEditable).toBe(true);
  expect(updates).toEqual([]);
  e.commands.insertContentAt(2, '!'); // 대조군 — 진짜 편집은 알린다
  expect(updates).toEqual(['글!']);
});

test('필기 REQ-05 · 사진 줄은 자리표시 노드로 열리고 같은 마크다운으로 돌아온다', () => {
  for (const shape of [IMG(1), `앞 ${IMG(1)} 뒤`, `앞\n\n${IMG(1)}\n\n뒤`, `- [ ] 할 일 ${IMG(2)}`]) {
    const { e } = open(shape);
    expect([shape, noteMarkdown(e)]).toEqual([shape, shape]);
    expect(photos(e)).toBeGreaterThan(0);
    const holder = e.view.dom.querySelector('.note-photo');
    expect(holder?.getAttribute('aria-label')).toBe('필기 사진 — 웹에서 볼 수 있어요');
    expect(e.view.dom.querySelector('img[src]')).toBeNull(); // 네트워크 0 — 사진을 불러오지 않는다(ProseMirror-separator는 src 없는 자리 맞춤)
  }
});

test('필기 REQ-05 · 사진 노드를 지우는 편집은 거부되고 photo-locked를 알린다 · 다른 편집은 된다', () => {
  const body = `앞\n\n${IMG(1)}\n\n뒤`;
  const { e, updates, notices } = open(body);
  e.commands.deleteRange({ from: 0, to: e.state.doc.content.size });
  expect(noteMarkdown(e)).toBe(body);
  expect(notices).toEqual(['photo-locked']);
  expect(updates).toEqual([]);
  e.commands.insertContentAt(2, '!');
  expect(noteMarkdown(e)).toBe(`앞!\n\n${IMG(1)}\n\n뒤`);
  e.commands.deleteRange({ from: e.state.doc.content.size - 2, to: e.state.doc.content.size - 1 }); // 「뒤」 지우기
  expect(noteMarkdown(e)).toBe(`앞!\n\n${IMG(1)}`);
  expect(notices).toEqual(['photo-locked']);
});

test('필기 REQ-05 · 붙여넣은 HTML의 img는 노드가 되지 않는다(사진 수 0 · 글은 들어간다)', () => {
  const { e } = open('');
  e.view.pasteHTML('<p>가<img src="/api/study/notes/images/5"><img src="https://example.com/x.jpg">나</p>');
  expect(photos(e)).toBe(0);
  expect(noteMarkdown(e)).toBe('가나');
});

test('필기 REQ-11 · append: 빈 문서면 첫 문단을 바꾸고 아니면 끝에 새 문단 · 편집기 안에서 「1. 」 「# 」 「**」는 글자다(입력 규칙 없음)', () => {
  const a = open('');
  appendParagraph(a.e, '1. 가');
  expect(a.e.state.doc.childCount).toBe(1);
  expect(a.e.state.doc.firstChild!.type.name).toBe('paragraph');
  expect(a.e.state.doc.firstChild!.textContent).toBe('1. 가');
  const b = open('- 하나');
  appendParagraph(b.e, '# 나');
  appendParagraph(b.e, '**다**');
  const last = b.e.state.doc.lastChild!;
  expect(last.type.name).toBe('paragraph');
  expect(last.textContent).toBe('**다**');
  expect(b.e.state.doc.child(b.e.state.doc.childCount - 2).textContent).toBe('# 나');
  expect(b.e.state.doc.firstChild!.type.name).toBe('bulletList');
  appendParagraph(b.e, ''); // 빈 말은 아무것도 하지 않는다(빈 텍스트 노드는 ProseMirror가 던진다)
  expect(b.e.state.doc.lastChild!.textContent).toBe('**다**');
});

test('필기 REQ-11 · append: 빈 문단만 여럿인 새 장(엔터 · 웹뷰 입력)도 빈 문서다 — 들은 말 위에 빈 줄을 남기지 않고 spokenMarkdown과 같다', () => {
  for (const enters of [1, 2]) {
    const { e } = open('');
    e.commands.focus('start');
    for (let i = 0; i < enters; i += 1) e.commands.splitBlock(); // 아이패드 영상(2026-12-21): 글이 빈 문단 2칸 아래에 들어갔다
    expect([enters, e.state.doc.childCount]).toEqual([enters, enters + 1]);
    const before = noteMarkdown(e);
    appendParagraph(e, '가나다');
    expect([enters, e.state.doc.childCount, e.state.doc.firstChild!.textContent]).toEqual([enters, 1, '가나다']);
    expect([enters, noteMarkdown(e)]).toEqual([enters, spokenMarkdown(before, '가나다')]);
  }
  // 대조군 — 글 · 구분선이 하나라도 있으면 덮지 않고 끝에 붙인다(덮기 갈래가 여러 자식에 열려 글을 지우는 변이를 잡는다)
  const k = open('글');
  k.e.commands.focus('start');
  k.e.commands.splitBlock(); // [빈, 글]
  appendParagraph(k.e, '말');
  const kids: string[] = [];
  k.e.state.doc.forEach((n) => kids.push(n.textContent));
  expect(kids).toEqual(['', '글', '말']);
  const tail = open('글'); // [글, 빈] — 글을 쓰고 엔터를 친 흔한 꼴(마지막 자식만 보는 변이를 잡는다)
  tail.e.commands.focus('end');
  tail.e.commands.splitBlock();
  expect(tail.e.state.doc.childCount).toBe(2);
  appendParagraph(tail.e, '말');
  expect(tail.e.state.doc.firstChild!.textContent).toBe('글');
  expect(tail.e.state.doc.lastChild!.textContent).toBe('말');
  const hr = open('---');
  appendParagraph(hr.e, '말');
  expect([hr.e.state.doc.childCount, hr.e.state.doc.firstChild!.type.name]).toEqual([2, 'horizontalRule']);
});

test('필기 REQ-11 · append: 사진만 든 장이면 사진을 남기고 그 뒤에 새 문단', () => {
  const { e, notices } = open(IMG(3));
  appendParagraph(e, '들은 말');
  expect(photos(e)).toBe(1);
  expect(notices).toEqual([]);
  expect(noteMarkdown(e)).toBe(`${IMG(3)}\n\n들은 말`);
});

test('필기 REQ-11 · append는 편집 불가 편집기에서도 된다', () => {
  const { e, updates } = open('앞', false);
  appendParagraph(e, '뒤');
  expect(noteMarkdown(e)).toBe('앞\n\n뒤');
  expect(updates).toEqual(['앞\n\n뒤']);
});

test('필기 REQ-11 · spokenMarkdown은 appendParagraph + noteMarkdown과 같은 본문을 낸다', () => {
  const bodies = ['', '문단 끝', '- 하나\n- 둘', `글 ${IMG(4)}`, IMG(4)];
  const spoken = ['1. 가', '# 가', '**가**', 'a > b & c', 'a < b', '_가_ ~가~ [가]', '가 \\ 나 `다`'];
  for (const body of bodies) {
    for (const text of spoken) {
      const { e } = open(body);
      appendParagraph(e, text);
      expect([body, text, spokenMarkdown(body, text)]).toEqual([body, text, noteMarkdown(e)]);
    }
  }
  expect(spokenMarkdown('글', '')).toBe('글');
});

test('필기 REQ-11 · (한계) 줄 처음 「1. 」 「# 」로 넣은 말은 저장 뒤 다시 열면 목록 · 제목이 되고 글자는 남는다', () => {
  for (const [text, kind] of [['1. 가', 'orderedList'], ['# 가', 'heading']] as const) {
    const saved = spokenMarkdown('', text);
    const reopened = open(saved).e;
    expect([text, reopened.state.doc.firstChild!.type.name]).toEqual([text, kind]);
    expect(reopened.state.doc.textContent).toContain('가');
  }
});
