// 차례 문서의 순수 함수 — 잎 모듈(types · javaStrip만 import). draftSync · marginSave가 chat.ts 대신 여기를 가져와
// chat → aiStep → marginSave → chat 순환을 끊는다(여백 채팅 PR-2 리뷰). chat.ts가 다시 내보낸다.
import type { Turn } from '../api/types';
import { javaStrip } from './javaStrip';

export interface ChatDoc {
  turns: Turn[];
  unsent: string;
}

/** 기기 칸 → 차례 문서. turns가 없으면 옛 칸 — body가 옛 글 전체라 차례 하나(strip해 빈 글이면 0개 · 서버 NoteTurns.legacy와 같다). */
export function chatDoc(slot: { body: string; turns?: Turn[] }): ChatDoc {
  if (slot.turns === undefined) return { turns: javaStrip(slot.body) === '' ? [] : [{ text: slot.body, round: null, question: null }], unsent: '' };
  return { turns: slot.turns, unsent: slot.body };
}

/** 쪽지 전체 글 — 서버 NoteTurns.text()와 같은 규칙: 조각마다 strip · 빈 조각 건너뜀 · 빈 줄 하나로 잇는다(REQ-713). */
export function joinText(d: ChatDoc): string {
  return [...d.turns.map((x) => x.text), d.unsent].map(javaStrip).filter((s) => s !== '').join('\n\n');
}

/** 엄격한 차례 비교 — 둘 다 없으면 참 · 하나만 없으면 거짓 · 길이 · 글 · 참조가 모두 같아야 참(REQ-722). */
export function sameTurns(a?: Turn[], b?: Turn[]): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.length === b.length && a.every((x, k) => x.text === b[k].text && x.round === b[k].round && x.question === b[k].question);
}

/**
 * PUT 응답 차례 대조(REQ-722) — 서버가 앞뒤 공백만 걷었거나 기록에 없는 참조를 null로 지운 것이면 보낸 차례를 그대로 둔다
 * (dirty가 되풀이되지 않게). 그 밖에 다르면 서버 차례.
 */
export function keptTurns(sent: Turn[], server: Turn[]): Turn[] {
  const same =
    sent.length === server.length &&
    sent.every((x, k) => {
      const s = server[k];
      return s.text === javaStrip(x.text) && ((s.round === x.round && s.question === x.question) || (s.round === null && s.question === null));
    });
  return same ? sent : server;
}
