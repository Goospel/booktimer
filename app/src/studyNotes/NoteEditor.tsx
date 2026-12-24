'use dom';
// 공부 필기 편집기 — Expo DOM 컴포넌트(웹뷰) 안에서 웹 필기와 같은 Tiptap 설정으로 돈다(설계 2026-12-21 §5.3).
// 네트워크 · 토큰 · 기기 저장소를 만지지 않는다 — 글은 함수 prop으로 RN에 넘기고, RN이 저장한다(금지 표 「필기 REQ-13」).
// 핸들(load · append · blur)은 첫 렌더 값을 붙잡는다(의존 []) — 편집기 · key · 잠금 · prop은 ref로만 읽는다.
import type { Editor } from '@tiptap/core';
import type { DOMImperativeFactory, DOMProps } from 'expo/dom';
import { useDOMImperativeHandle } from 'expo/dom';
import { type CSSProperties, type Ref, useEffect, useRef, useState } from 'react';

import { appendParagraph, createNoteEditor, noteMarkdown, setLocked } from './editorCore';
import { runSlash, runTool, toolEnabled, toolOn, TOOLS } from './toolbar';
import type { SlashSuggestion } from './web/extensions';
import { foreignImageCount } from './web/noteImage';
import { droppedImages, filterSlashItems, pastedImages, type SlashItem, slashPosition } from './web/pure';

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

type Slash = { items: SlashItem[]; index: number; left: number; top: number; pick: (item: SlashItem) => void };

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
  const [slash, setSlashState] = useState<Slash | null>(null);
  const slashRef = useRef<Slash | null>(null);
  const setSlash = (s: Slash | null) => {
    slashRef.current = s;
    setSlashState(s);
  };

  const send = (body?: string) => {
    const e = editor.current;
    if (!e) return;
    void props.current.onChange(key.current, titleRef.current, body ?? noteMarkdown(e));
  };

  // 웹 RecallEditor의 슬래시와 같은 일 — 맞는 항목이 없으면 상자를 띄우지 않는다(그냥 「/」를 친 것일 수 있다)
  const slashSuggestion: SlashSuggestion = {
    char: '/',
    allowSpaces: false,
    startOfLine: false,
    items: ({ query }) => filterSlashItems(query),
    command: ({ editor: e, range, props: item }) => runSlash(e, range, (item as SlashItem).id),
    render: () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const open = (s: any) => {
        const items = s.items as SlashItem[];
        const rect = s.clientRect?.();
        if (items.length === 0 || !rect || props.current.locked) return setSlash(null);
        setSlash({
          items,
          index: 0,
          // 앱 행은 44(손가락) · 웹 사본 셈은 34 — 같은 높이 이상이 되게 개수를 올려 넘긴다(뒤집기가 늦지 않게 · 사본은 바이트 잠금)
          ...slashPosition(rect, { width: window.innerWidth, height: window.innerHeight }, Math.ceil((items.length * 44) / 34)),
          // 상자를 먼저 닫는다 — 두 번 고르면 두 번째가 이미 지워진 자리에 명령을 건다
          pick: (item) => {
            if (!slashRef.current) return;
            setSlash(null);
            s.command(item);
          },
        });
      };
      return {
        onStart: open,
        onUpdate: open,
        onKeyDown: ({ event }: { event: KeyboardEvent }) => onSlashKey(event),
        onExit: () => setSlash(null),
      };
    },
  };

  function onSlashKey(event: KeyboardEvent): boolean {
    const s = slashRef.current;
    if (!s) return false;
    const n = s.items.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      setSlash({ ...s, index: (s.index + (event.key === 'ArrowDown' ? 1 : n - 1)) % n });
      return true;
    }
    // Tab도 Enter와 같은 자리 — 안 먹으면 Tab 키맵이 고르려던 손으로 목록을 만든다
    if (event.key === 'Enter' || event.key === 'Tab') {
      s.pick(s.items[s.index]);
      return true;
    }
    if (event.key === 'Escape') {
      setSlash(null);
      return true;
    }
    return false;
  }

  const notice = (k: 'photo-paste' | 'photo-locked') => void props.current.onNotice(k);

  const handle = (): NoteEditorHandle => ({
    load: (k: number, t: string, body: string) => {
      editor.current?.destroy();
      setSlash(null);
      key.current = k;
      titleRef.current = t;
      setTitle(t);
      if (!bodyEl.current) return;
      editor.current = createNoteEditor({
        element: bodyEl.current,
        body,
        slash: slashSuggestion,
        editable: !props.current.locked,
        onUpdate: (md) => send(md),
        notice,
        onTransaction: () => setTick((x) => x + 1),
        editorProps: {
          // 사진은 웹에서만 넣는다 — 사진 파일이면 넣지 않고 알리고, 글과 함께 온 남의 사진은 글만 넣고 알린다
          handlePaste: (_view, event) => {
            if (pastedImages(event.clipboardData).length > 0) {
              notice('photo-paste');
              return true;
            }
            // 안내는 붙여넣기 뒤에 — 먼저 보내면 붙여넣기의 onChange(실제 편집)가 안내를 바로 걷는다
            if (foreignImageCount(event.clipboardData?.getData('text/html') ?? '') > 0) setTimeout(() => notice('photo-paste'), 0);
            return false;
          },
          handleDrop: (_view, event, _slice, moved) => {
            if (moved || droppedImages(event.dataTransfer).length === 0) return false;
            notice('photo-paste');
            return true;
          },
        },
      });
      setTick((x) => x + 1);
    },
    append: (text: string) => {
      if (editor.current) appendParagraph(editor.current, text);
    },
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

  // 잠금은 prop — load와 순서가 엇갈려도 마지막 값으로 수렴한다. 참으로 바뀐 끝에 onLocked(그 앞의 onChange는 모두 먼저 닿았다)
  const firstLock = useRef(true);
  useEffect(() => {
    const e = editor.current;
    if (e) setLocked(e, p.locked);
    if (p.locked) setSlash(null);
    setTick((x) => x + 1);
    if (firstLock.current) {
      firstLock.current = false;
      if (!p.locked) return;
    }
    if (p.locked) void props.current.onLocked();
  }, [p.locked]);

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

  const e = editor.current;
  // 웹 빈 판정 그대로 — 글자가 없고 블록이 문단뿐일 때만(빈 목록 항목 위에 안내가 겹치지 않게)
  let empty = !e || e.isEmpty;
  e?.state.doc.forEach((node) => {
    if (node.type.name !== 'paragraph') empty = false;
  });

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
      <div className="note-tools" role="toolbar" aria-label="서식">
        {TOOLS.map((t) => {
          const on = !!e && toolOn(e, t.id);
          return (
            <button
              key={t.id}
              type="button"
              className={on ? 'note-tool is-on' : 'note-tool'}
              aria-label={t.label}
              aria-pressed={on}
              disabled={!e || !toolEnabled(e, t.id, p.locked)}
              // 편집기 focus와 소프트 키보드를 지킨다(웹 mousedown.prevent와 같은 이유)
              onPointerDown={(ev) => ev.preventDefault()}
              onClick={() => editor.current && runTool(editor.current, t.id)}
            >
              {t.text ? (
                <span className="note-tool-text">{t.text}</span>
              ) : (
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  {t.paths.map((d) => (
                    <path key={d} d={d} />
                  ))}
                </svg>
              )}
            </button>
          );
        })}
      </div>
      <div className="note-scroll">
        <div ref={bodyEl} className="note-body" />
        {empty && <p className="note-placeholder">책을 보며 그때그때 적어 보세요 — 쓰는 대로 저장돼요.</p>}
      </div>
      {slash && (
        <ul className="note-slash" role="listbox" aria-label="블록 바꾸기" style={{ left: slash.left, top: slash.top }}>
          {slash.items.map((item, i) => (
            <li
              key={item.id}
              role="option"
              aria-selected={i === slash.index}
              className={i === slash.index ? 'is-on' : undefined}
              // ↑↓로 고른 항목이 상자 아래(최대 220 · 행 44)로 숨지 않게
              ref={i === slash.index ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              onPointerDown={(ev) => {
                ev.preventDefault();
                slash.pick(item);
              }}
            >
              {item.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const themeVars = (t: NoteTheme) =>
  ({
    '--bg': t.bg,
    '--bg2': t.bg2,
    '--ink': t.ink,
    '--text2': t.text2,
    '--line': t.line,
    '--highlight': t.highlight,
    '--fs': `${t.fontSize}px`,
    '--lh': `${t.lineHeight}px`,
  }) as CSSProperties;

// 글꼴은 앱 Plex가 웹뷰에 없으면 시스템 글꼴로 — 받아들인다(설계 §5.3 규칙 10). 움직임 없음(정적 표현)
const CSS = `
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body, #root { margin: 0; padding: 0; height: 100%; background: var(--bg); -webkit-text-size-adjust: 100%; }
.note-root { position: relative; display: flex; flex-direction: column; flex: 1; min-width: 0; overflow: hidden; height: 100vh; background: var(--bg); color: var(--ink);
  font-family: 'IBM Plex Sans KR', -apple-system, system-ui, sans-serif; font-size: var(--fs); line-height: var(--lh); }
.note-title { flex: none; width: 100%; border: 0; outline: 0; background: transparent; color: var(--ink); font: inherit; caret-color: var(--ink);
  font-weight: 600; font-size: calc(var(--fs) * 1.294); line-height: 1.36; letter-spacing: -0.02em; padding: 14px 0 10px; }
.note-title::placeholder { color: var(--text2); font-weight: 400; font-size: var(--fs); letter-spacing: 0; }
.note-title:disabled { opacity: 1; -webkit-text-fill-color: var(--ink); }
.note-tools { flex: none; display: flex; overflow-x: auto; scrollbar-width: none;
  border-top: 0.5px solid var(--line); border-bottom: 0.5px solid var(--line); }
.note-tools::-webkit-scrollbar { display: none; }
.note-tool { flex: none; width: 44px; height: 44px; display: grid; place-items: center; border: 0; border-radius: 8px; margin: 2px 0;
  background: transparent; color: var(--text2); padding: 0; }
.note-tool svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.note-tool-text { font-size: 14px; font-weight: 600; letter-spacing: 0; }
.note-tool.is-on { background: var(--bg2); color: var(--ink); }
.note-tool:disabled { opacity: 0.32; }
.note-tool:focus-visible { outline: 1px solid var(--ink); outline-offset: -3px; }
.note-scroll { position: relative; flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.note-placeholder { position: absolute; top: 16px; left: 0; right: 0; margin: 0; color: var(--text2); pointer-events: none; }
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
.note-body blockquote { margin: 0 0 0.5em; padding-left: 12px; border-left: 1px solid var(--ink); }
.note-body hr { border: 0; border-top: 0.5px solid var(--line); margin: 1em 0; }
.note-body mark { background: var(--highlight); color: inherit; padding: 0 1px; }
.note-body u { text-decoration-thickness: 1px; text-underline-offset: 3px; }
.note-body strong { font-weight: 600; }
.note-photo { display: inline-block; padding: 0 8px; margin: 0 2px; border-radius: 2px; background: var(--bg2);
  color: var(--text2); font-size: calc(var(--fs) * 0.77); line-height: calc(var(--lh) * 0.79); vertical-align: 1px; user-select: none; }
.note-photo.ProseMirror-selectednode { outline: 1px solid var(--ink); }
.note-slash { position: fixed; z-index: 2; min-width: 148px; max-height: 220px; overflow-y: auto; margin: 0; padding: 4px; list-style: none;
  background: var(--bg2); border: 0.5px solid var(--line); border-radius: 8px; }
.note-slash li { height: 44px; display: flex; align-items: center; padding: 0 10px; border-radius: 6px; font-size: min(calc(var(--fs) * 0.88), 20px); color: var(--ink); white-space: nowrap; }
.note-slash li.is-on { background: var(--bg); }
`;
