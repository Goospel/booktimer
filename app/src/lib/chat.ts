// 여백 채팅 — 차례 모델(설계 2026-12-13-margin-owl-chat §5.3 · PR-2). 순수 함수만 — 화면은 배선만 한다(PR-3).
// 차례 = 보내기 한 번 · unsent = 아직 안 보낸 입력칸 글. 차례에는 질문 글자가 없고 질문 기록의 번호만 있다(R-12 · REQ-221).
import type { Question, QuestionLog, Round, Step, Turn } from '../api/types';
import { FOLLOW_MIN_BODY, hasMaterial, ROUNDS_MAX } from './aiStep';
import { javaStrip } from './marginSave';

export interface ChatDoc {
  turns: Turn[];
  unsent: string;
}
/** 입력칸이 무엇을 쓰나 — 번호 = 지난 차례 */
export type Target = 'unsent' | 'quote' | number;
export type ChatItem = { kind: 'turn'; index: number; label: string } | { kind: 'owl'; round: number };

const blank = (s: string) => javaStrip(s) === '';

/** 기기 칸 → 차례 문서. turns가 없으면 옛 칸 — body가 옛 글 전체라 차례 하나(빈 글이면 0개 · 서버 NoteTurns.legacy와 같다). */
export function chatDoc(slot: { body: string; turns?: Turn[] }): ChatDoc {
  if (slot.turns === undefined) return { turns: slot.body === '' ? [] : [{ text: slot.body, round: null, question: null }], unsent: '' };
  return { turns: slot.turns, unsent: slot.body };
}

/** 쪽지 전체 글 — 서버 NoteTurns.text()와 같은 규칙: 조각마다 strip · 빈 조각 건너뜀 · 빈 줄 하나로 잇는다(REQ-713). */
export function joinText(d: ChatDoc): string {
  return [...d.turns.map((x) => x.text), d.unsent].map(javaStrip).filter((s) => s !== '').join('\n\n');
}

/** 입력칸 글 — unsent · 그 차례 글 · 옮긴 문장. */
export function typedOf(d: ChatDoc, t: Target, quote: string): string {
  if (t === 'unsent') return d.unsent;
  if (t === 'quote') return quote;
  return d.turns[t]?.text ?? '';
}

/** 입력칸 글을 대상에 넣은 새 문서(번호면 editTurn). */
export function withTyped(d: ChatDoc, t: 'unsent' | number, text: string): ChatDoc {
  return t === 'unsent' ? { ...d, unsent: text } : editTurn(d, t, text);
}

/** 그 쪽지 기록에 있는 질문을 가리키는 참조인가 — 없는 참조는 없는 것으로 본다(서버 REQ-703과 같은 범위). */
const hasRef = (x: Turn, rounds: Round[]) =>
  x.round !== null && x.question !== null && x.round >= 0 && x.question >= 0 && x.question < (rounds[x.round]?.questions.length ?? 0);

/** 라운드의 자리 = 그 앞에 오는 차례 수. 옛 라운드(after 없음)는 bodyChars > 0이면 1, 아니면 0 · 차례 수로 자른다. */
const roundPos = (rd: Round, size: number) => Math.max(0, Math.min(rd.after ?? (rd.bodyChars > 0 ? 1 : 0), size));

/**
 * 대화 한 줄(REQ-714 · 721): i번째 차례 앞에 자리가 i인 라운드, 그다음 i번째 차례. 빈 차례는 그리지 않는다.
 * 라벨: 참조가 있으면 「답 N」(보이는 답만 센다), 첫 차례면 「처음 생각」, 그 밖은 「이어 쓴 생각」.
 */
export function chatItems(d: ChatDoc, rounds: Round[]): ChatItem[] {
  const items: ChatItem[] = [];
  let answers = 0;
  for (let i = 0; i <= d.turns.length; i++) {
    rounds.forEach((rd, k) => {
      if (roundPos(rd, d.turns.length) === i) items.push({ kind: 'owl', round: k });
    });
    const x = d.turns[i];
    if (x === undefined || blank(x.text)) continue;
    // 처음 생각까지 지웠으면 다음 차례는 「처음 생각」이 아니다(설계 §7) — 그래서 「첫 보이는 차례」가 아니라 첫 차례(0번)다
    const label = hasRef(x, rounds) ? `답 ${++answers}` : i === 0 ? '처음 생각' : '이어 쓴 생각';
    items.push({ kind: 'turn', index: i, label });
  }
  return items;
}

/**
 * 올빼미 말풍선에 보일 질문(REQ-715 · Q5 (나) · REQ-726). 고른 질문 = 마지막 라운드의 focus, 없으면 그 라운드에 답한 질문.
 * 마지막 ASK를 아직 안 골랐으면 앞 3개가 선택지 · 나머지가 「다른 질문 N개」. 그 밖은 고른 질문(없으면 첫 질문) + 나머지.
 * 펼치기 상태는 화면이 쥔다 — others는 늘 접힌 목록 전체다.
 */
export function owlView(log: QuestionLog, round: number, d: ChatDoc, focus: string | null): { choices: Question[] | null; shown: Question | null; others: Question[]; pickable: boolean } {
  const rd = log.rounds[round];
  const qs = rd?.questions ?? [];
  const pickable = round === log.rounds.length - 1;
  const focused = pickable && focus !== null ? qs.findIndex((x) => x.text === focus) : -1;
  const answered = d.turns.find((x) => x.round === round && x.question !== null && x.question >= 0 && x.question < qs.length)?.question ?? -1;
  const chosen = focused >= 0 ? focused : answered;
  if (chosen < 0 && pickable && rd?.step === 'ASK') return { choices: qs.slice(0, 3), shown: null, others: qs.slice(3), pickable };
  const at = Math.max(chosen, 0);
  return { choices: null, shown: qs[at] ?? null, others: qs.filter((_, k) => k !== at), pickable };
}

/** 고르기(REQ-726) — 칸 패치는 focus뿐이다(REQ-221). 고른 질문을 다시 누르면 풀린다. */
export function togglePick(q: Question, focus: string | null): { focus: string | null } {
  return { focus: q.text === focus ? null : q.text };
}

/** 마지막 FOLLOW의 보이는 질문 anchor가 바로 앞 내 차례 글에 있으면 그 구간 + 「「anchor」에 이어진 질문」(REQ-716). */
export function aboutOf(log: QuestionLog, d: ChatDoc, focus: string | null): { about: string | null; hit: { turn: number; start: number; end: number } | null } {
  const none = { about: null, hit: null };
  const last = log.rounds.length - 1;
  const rd = log.rounds[last];
  if (rd?.step !== 'FOLLOW') return none;
  const anchor = owlView(log, last, d, focus).shown?.anchor ?? null;
  if (anchor === null || anchor === '') return none;
  let turn = roundPos(rd, d.turns.length) - 1;
  while (turn >= 0 && blank(d.turns[turn].text)) turn--;
  const start = turn >= 0 ? d.turns[turn].text.indexOf(anchor) : -1;
  return start < 0 ? none : { about: anchor, hit: { turn, start, end: start + anchor.length } };
}

/** 보내기(REQ-717) — unsent가 새 차례가 된다. 차례 글 = 친 글 그대로(질문 글자 0) · 질문은 마지막 라운드의 참조로만. 공백뿐이면 d 그대로. */
export function sendTurn(d: ChatDoc, log: QuestionLog, focus: string | null): ChatDoc {
  if (blank(d.unsent)) return d;
  const round = log.rounds.length - 1;
  const question = focus === null || round < 0 ? -1 : log.rounds[round].questions.findIndex((x) => x.text === focus);
  const ref = question >= 0 ? { round, question } : { round: null, question: null };
  return { turns: [...d.turns, { text: d.unsent, ...ref }], unsent: '' };
}

/** 지난 차례 고치기(REQ-719) — 그 차례 글만 바꾼다. 목록은 줄지 않는다(비우면 빈 차례). */
export function editTurn(d: ChatDoc, index: number, text: string): ChatDoc {
  if (d.turns[index] === undefined) return d;
  return { ...d, turns: d.turns.map((x, k) => (k === index ? { ...x, text } : x)) };
}

export type AiReason = 'consent' | 'full' | 'short' | 'offline' | 'today' | 'nothing';

/** 보낸 뒤 부를 단계(REQ-718) — 라운드 0이면 ASK(재료 필요), 아니면 FOLLOW(이은 글 30자). 부르지 않으면 이유. */
export function nextAi(p: { rounds: number; consent: boolean; offline: boolean; remainingToday: number; quote: string | null; text: string }): { step: Step } | { reason: AiReason } {
  if (p.rounds >= ROUNDS_MAX) return { reason: 'full' };
  if (p.offline) return { reason: 'offline' };
  if (!p.consent) return { reason: 'consent' };
  if (p.remainingToday <= 0) return { reason: 'today' };
  if (p.rounds === 0) return hasMaterial({ quote: p.quote, thought: p.text, boxes: 0 }) ? { step: 'ASK' } : { reason: 'nothing' };
  return p.text.trim().length >= FOLLOW_MIN_BODY ? { step: 'FOLLOW' } : { reason: 'short' };
}

/** 입력칸 상한(REQ-720) = 상한 − 나머지를 이은 길이 − 빈 줄(나머지가 있으면 2). 지금 칸 글보다 작아지지 않는다. */
export function composerMax(d: ChatDoc, target: 'unsent' | number, limit: number): number {
  const rest = joinText(withTyped(d, target, ''));
  return Math.max(limit - rest.length - (rest === '' ? 0 : 2), typedOf(d, target, '').length);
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
