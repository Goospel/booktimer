'use dom';
// 공부 필기 편집기 — Expo DOM 컴포넌트(웹뷰) 안에서 웹 필기와 같은 Tiptap 설정으로 돈다(설계 2026-12-21 §5.3).
// 네트워크 · 토큰 · 기기 저장소를 만지지 않는다 — 글은 함수 prop으로 RN에 넘기고, RN이 저장한다(금지 표 「필기 REQ-13」).
// 핸들(load · append · blur)은 첫 렌더 값을 붙잡는다(의존 []) — 편집기 · key · 잠금 · prop은 ref로만 읽는다.
import type { Editor } from '@tiptap/core';
import type { DOMImperativeFactory, DOMProps } from 'expo/dom';
import { useDOMImperativeHandle } from 'expo/dom';
import { type CSSProperties, type Ref, useEffect, useRef, useState } from 'react';

import { createNoteEditor, noteMarkdown } from './editorCore';
import type { SlashSuggestion } from './web/extensions';

export interface NoteTheme {
  bg: string;
  bg2: string;
  ink: string;
  text2: string;
  mark: string;
  line: string;
  highlight: string;
  danger: string;
  fontSize: number;
  lineHeight: number;
}

/** 네이티브 → DOM 호출(injectJavaScript)이라 반환값이 없다 · 인자는 JSON 값만 */
export interface NoteEditorHandle {
  /** 편집기를 새로 만든다(되돌리기 기록도 새로) · key를 기억 · onChange는 내지 않는다 */
  load(key: number, title: string, body: string): void;
  /** 들은 말 — 끝에 새 문단. 잠겨 있어도 된다 */
  append(text: string): void;
  /** 제목 · 본문 focus를 놓는다(키보드가 내려간다) */
  blur(): void;
}

type Props = {
  ref: Ref<NoteEditorHandle>;
  theme: NoteTheme;
  locked: boolean;
  onReady: () => Promise<void>;
  /** locked가 참으로 바뀌어 편집기에 걸린 직후 한 번(장 바꾸기가 기다린다 — §5.3 규칙 4) */
  onLocked: () => Promise<void>;
  onChange: (key: number, title: string, body: string) => Promise<void>;
  onNotice: (kind: 'photo-paste' | 'photo-locked') => Promise<void>;
  onError: (message: string) => Promise<void>;
  dom?: DOMProps;
};

const SLASH_OFF: SlashSuggestion = { char: '/', items: () => [] };

export default function NoteEditor(p: Props) {
  const props = useRef(p);
  props.current = p;
  const bodyEl = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const key = useRef(0);
  const titleRef = useRef('');
  const titleEl = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [, setTick] = useState(0);

  const send = (body?: string) => {
    const e = editor.current;
    if (!e) return;
    void props.current.onChange(key.current, titleRef.current, body ?? noteMarkdown(e));
  };

  const handle = (): NoteEditorHandle => ({
      load: (k: number, t: string, body: string) => {
        editor.current?.destroy();
        key.current = k;
        titleRef.current = t;
        setTitle(t);
        if (!bodyEl.current) return;
        editor.current = createNoteEditor({
          element: bodyEl.current,
          body,
          slash: SLASH_OFF,
          editable: !props.current.locked,
          onUpdate: (md) => send(md),
          notice: (n) => void props.current.onNotice(n),
          onTransaction: () => setTick((x) => x + 1),
        });
        setTick((x) => x + 1);
      },
      append: () => undefined,
      blur: () => {
        titleEl.current?.blur();
        editor.current?.commands.blur();
      },
    });
  // 핸들 함수는 JSON 인자만 받는다(다리) — 우리 핸들은 숫자 · 글만 받아 그 안이다. 훅의 색인 타입에 맞추려고 넓힌다
  useDOMImperativeHandle(p.ref as unknown as Ref<DOMImperativeFactory>, handle as unknown as () => DOMImperativeFactory, []);

  // 준비 신호는 핸들 등록 효과 다음 — RN은 이 신호 전엔 load를 부르지 않는다(반환값 없는 호출이 허공에 사라진다)
  useEffect(() => {
    void props.current.onReady();
  }, []);

  // 오류 다리 — 웹뷰 안 오류는 Metro에 WARN으로(REQ-14)
  useEffect(() => {
    const onError = (ev: ErrorEvent) => void props.current.onError(String(ev.message));
    const onReject = (ev: PromiseRejectionEvent) => void props.current.onError(String(ev.reason));
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onReject);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onReject);
      editor.current?.destroy();
    };
  }, []);

  // 키보드가 올라와 칸이 줄면 캐럿을 다시 보인다
  useEffect(() => {
    const onResize = () => {
      if (editor.current?.isFocused) editor.current.commands.scrollIntoView();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const onTitle = (t: string) => {
    titleRef.current = t;
    setTitle(t);
    send();
  };

  return (
    <div className="note-root" style={themeVars(p.theme)}>
      <style>{CSS}</style>
      <input
        ref={titleEl}
        className="note-title"
        aria-label="필기 제목"
        maxLength={200}
        placeholder="제목 (목록에 이름이 필요하면 적어 주세요)"
        value={title}
        disabled={p.locked}
        onChange={(ev) => onTitle(ev.target.value)}
        onKeyDown={(ev) => {
          if ((ev.key === 'Enter' || (ev.key === 'Tab' && !ev.shiftKey)) && !ev.nativeEvent.isComposing) {
            ev.preventDefault();
            editor.current?.commands.focus('start');
          }
        }}
      />
      <div className="note-scroll">
        <div ref={bodyEl} className="note-body" />
      </div>
    </div>
  );
}

const themeVars = (t: NoteTheme) =>
  ({
    '--bg': t.bg,
    '--bg2': t.bg2,
    '--ink': t.ink,
    '--text2': t.text2,
    '--mark': t.mark,
    '--line': t.line,
    '--highlight': t.highlight,
    '--danger': t.danger,
    '--fs': `${t.fontSize}px`,
    '--lh': `${t.lineHeight}px`,
  }) as CSSProperties;

// 글꼴은 앱 Plex가 웹뷰에 없으면 시스템 글꼴로 — 받아들인다(설계 §5.3 규칙 10)
const CSS = `
* { box-sizing: border-box; }
html, body, #root { margin: 0; padding: 0; height: 100%; background: var(--bg); -webkit-text-size-adjust: 100%; }
.note-root { display: flex; flex-direction: column; height: 100vh; background: var(--bg); color: var(--ink);
  font-family: 'IBM Plex Sans KR', -apple-system, system-ui, sans-serif; font-size: var(--fs); line-height: var(--lh); }
.note-title { flex: none; border: 0; outline: 0; background: transparent; color: var(--ink); font: inherit;
  font-weight: 600; font-size: calc(var(--fs) * 1.294); line-height: 1.36; letter-spacing: -0.02em; padding: 12px 0 12px; }
.note-title::placeholder { color: var(--text2); font-weight: 400; font-size: var(--fs); letter-spacing: 0; }
.note-title:disabled { opacity: 1; -webkit-text-fill-color: var(--ink); }
.note-scroll { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.note-body .ProseMirror { outline: 0; min-height: 100%; padding: 16px 0 48px; white-space: pre-wrap; word-break: break-word; caret-color: var(--ink); }
.note-body p { margin: 0 0 0.5em; }
.note-body h1 { font-size: calc(var(--fs) * 1.294); line-height: 1.36; font-weight: 600; letter-spacing: -0.02em; margin: 1em 0 0.4em; }
.note-body h2 { font-size: calc(var(--fs) * 1.118); line-height: 1.5; font-weight: 600; margin: 0.9em 0 0.3em; }
.note-body h1:first-child, .note-body h2:first-child { margin-top: 0; }
.note-body ul, .note-body ol { margin: 0 0 0.5em; padding-left: 1.4em; }
.note-body li > p { margin: 0; }
.note-body ul[data-type="taskList"] { list-style: none; padding-left: 0.2em; }
.note-body ul[data-type="taskList"] li { display: flex; gap: 0.5em; align-items: flex-start; }
.note-body ul[data-type="taskList"] li > label { flex: none; margin-top: calc((var(--lh) - 18px) / 2); }
.note-body ul[data-type="taskList"] input { width: 18px; height: 18px; margin: 0; accent-color: var(--ink); }
.note-body ul[data-type="taskList"] li > div { flex: 1; min-width: 0; }
.note-body blockquote { margin: 0 0 0.5em; padding-left: 12px; border-left: 1px solid var(--ink); color: var(--ink); }
.note-body hr { border: 0; border-top: 0.5px solid var(--line); margin: 1em 0; }
.note-body mark { background: var(--highlight); color: inherit; padding: 0 1px; }
.note-body u { text-decoration-thickness: 1px; text-underline-offset: 3px; }
.note-body strong { font-weight: 600; }
.note-photo { display: inline-block; padding: 0 8px; margin: 0 2px; border-radius: 2px; background: var(--bg2);
  color: var(--text2); font-size: 13px; line-height: 22px; vertical-align: 1px; user-select: none; }
.note-photo.ProseMirror-selectednode { outline: 1px solid var(--ink); }
`;
