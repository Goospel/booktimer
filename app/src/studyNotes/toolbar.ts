// 공부 필기 툴바 · 슬래시 명령(설계 2026-12-21 §5.4) — 웹 RecallEditor.vue의 TOOLBAR · run() · isOn · isEnabled 사본.
// 아이콘 = 웹 필기 툴바와 같은 24×24 path(이모지 0). toolbar.test가 웹 원본과 id · 이름 · path를 대조한다.
import type { Editor } from '@tiptap/core';

export type ToolId =
  | 'h1'
  | 'h2'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'bold'
  | 'underline'
  | 'highlight'
  | 'blockquote'
  | 'horizontalRule'
  | 'sink'
  | 'lift'
  | 'undo';

export interface Tool {
  id: ToolId;
  label: string;
  paths: string[];
  /** 글자로 그리는 편이 또렷한 것(H1 · H2)만 */
  text?: string;
}

export const TOOLS: readonly Tool[] = [
  { id: 'h1', label: '큰 제목', paths: [], text: 'H1' },
  { id: 'h2', label: '작은 제목', paths: [], text: 'H2' },
  { id: 'bulletList', label: '글머리 목록', paths: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4.5 6h.01', 'M4.5 12h.01', 'M4.5 18h.01'] },
  { id: 'orderedList', label: '번호 목록', paths: ['M10 6h10', 'M10 12h10', 'M10 18h10', 'M4 4.5h1V9', 'M3.5 15h2l-2 3h2'] },
  { id: 'taskList', label: '체크 목록', paths: ['M3 5.5h6v6H3z', 'M4.5 8.5l1.5 1.5 2.5-3', 'M13 8.5h8', 'M13 16h8'] },
  { id: 'bold', label: '굵게', paths: ['M7 5h5.5a3.5 3.5 0 0 1 0 7H7z', 'M7 12h6.5a3.5 3.5 0 0 1 0 7H7z'] },
  { id: 'underline', label: '밑줄', paths: ['M7 4v6a5 5 0 0 0 10 0V4', 'M5 20h14'] },
  { id: 'highlight', label: '형광펜', paths: ['M9 13l-4 4v2h4l10-10-4-4z', 'M4 22h16'] },
  { id: 'blockquote', label: '인용', paths: ['M5 6v12', 'M10 9h9', 'M10 15h9'] },
  { id: 'horizontalRule', label: '구분선', paths: ['M4 12h16'] },
  { id: 'sink', label: '들여쓰기', paths: ['M4 6h16', 'M10 12h10', 'M4 18h16', 'M4 10l3 2-3 2'] },
  { id: 'lift', label: '내어쓰기', paths: ['M4 6h16', 'M10 12h10', 'M4 18h16', 'M7 10l-3 2 3 2'] },
  { id: 'undo', label: '되돌리기', paths: ['M4 10h9a5 5 0 0 1 0 10H8', 'M4 10l4-4', 'M4 10l4 4'] },
];

/** 지금 그 서식으로 쓰고 있나(웹 isOn) */
export function toolOn(e: Editor, id: string): boolean {
  switch (id) {
    case 'h1':
      return e.isActive('heading', { level: 1 });
    case 'h2':
      return e.isActive('heading', { level: 2 });
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
    case 'blockquote':
    case 'bold':
    case 'underline':
    case 'highlight':
      return e.isActive(id);
    default:
      return false;
  }
}

/** 들여쓰기 · 내어쓰기는 목록 안에서만, 되돌리기는 되돌릴 게 있을 때만(웹 isEnabled) */
export function toolEnabled(e: Editor, id: string, locked: boolean): boolean {
  if (locked) return false;
  if (id === 'sink' || id === 'lift') return e.isActive('listItem') || e.isActive('taskItem');
  if (id === 'undo') return e.can().undo();
  return true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function run(chain: any, id: string): void {
  switch (id) {
    case 'h1': chain.toggleHeading({ level: 1 }); break;
    case 'h2': chain.toggleHeading({ level: 2 }); break;
    case 'bulletList': chain.toggleBulletList(); break;
    case 'orderedList': chain.toggleOrderedList(); break;
    case 'taskList': chain.toggleTaskList(); break;
    case 'blockquote': chain.toggleBlockquote(); break;
    case 'horizontalRule': chain.setHorizontalRule(); break;
    case 'bold': chain.toggleBold(); break;
    case 'underline': chain.toggleUnderline(); break;
    case 'highlight': chain.toggleHighlight(); break;
    // 체크 목록 항목은 taskItem — 웹(Tab 키)과 달리 앱은 툴바가 유일한 길이라 둘 다 본다(iPhone 키보드엔 Tab이 없다)
    case 'sink': chain.command(({ commands }: { commands: Editor['commands'] }) => commands.sinkListItem('listItem') || commands.sinkListItem('taskItem')); break;
    case 'lift': chain.command(({ commands }: { commands: Editor['commands'] }) => commands.liftListItem('listItem') || commands.liftListItem('taskItem')); break;
    case 'undo': chain.undo(); break;
  }
}

// isEditable을 먼저 보는 까닭: 명령은 setEditable(false)를 무시한다(웹 실측 — RecallEditor.vue 365행 주석)
export function runTool(e: Editor, id: string): void {
  if (!e.isEditable) return;
  const chain = e.chain().focus();
  run(chain, id);
  chain.run();
}

export function runSlash(e: Editor, range: { from: number; to: number }, id: string): void {
  if (!e.isEditable) return;
  const chain = e.chain().focus().deleteRange(range);
  run(chain, id);
  chain.run();
}
