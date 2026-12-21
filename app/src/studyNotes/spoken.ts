// 들은 말을 넣은 뒤의 본문(설계 2026-12-21 §5.4) — appendParagraph + noteMarkdown과 같은 값을 편집기 없이 낸다.
// RN 제어기가 칸에 먼저 쓰는 값이라 tiptap을 import하지 않는다(./web/pure만 — RN도 import한다). editorCore.test가 편집기 값과 대조한다.
import { cleanMarkdown } from './web/pure';

/** 직렬화 규칙(@tiptap/markdown): 엔티티를 먼저 바꾸고 마크다운 기호를 이스케이프한다 — cleanMarkdown이 뜻이 안 바뀌는 엔티티만 되돌린다. */
const asParagraph = (text: string): string =>
  cleanMarkdown(
    text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/([\\`*_[\]~])/g, '\\$1'),
  );

// shortcut: 편집기 직렬화와 어긋나는 드문 꼴(빈 문단만 여럿인 새 장은 같다 — editorCore.test REQ-11)은 편집기 값과 다를 수 있다 — 뒤이어 온 편집기 onChange가 바른 값으로 덮어 저장이 한 번 더 돌 뿐 글은 잃지 않는다
export function spokenMarkdown(body: string, text: string): string {
  if (text === '') return body;
  const md = asParagraph(text);
  return body === '' ? md : `${body}\n\n${md}`;
}
