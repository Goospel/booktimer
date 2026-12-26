// 여백 채팅 — 차례 모델(설계 2026-12-13-margin-owl-chat §5.3 · PR-2). 순수 함수만 — 화면은 배선만 한다(PR-3).
// 차례 = 보내기 한 번 · unsent = 아직 안 보낸 입력칸 글. 차례에는 질문 글자가 없고 질문 기록의 번호만 있다(R-12 · REQ-221).
import type { Question, QuestionLog, Round, Step, Turn } from '../api/types';
import { FOLLOW_MIN_BODY, hasMaterial, ROUNDS_MAX } from './aiStep';
import { javaStrip } from './javaStrip';
import { type ChatDoc, joinText } from './turns';

export { type ChatDoc, chatDoc, joinText, keptTurns, sameTurns } from './turns';

/** 입력칸이 무엇을 쓰나 — 번호 = 지난 차례 */
export type Target = 'unsent' | 'quote' | number;
export type ChatItem = { kind: 'turn'; index: number; label: string } | { kind: 'owl'; round: number };

const blank = (s: string) => javaStrip(s) === '';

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

/** 쪽지를 열 때 고른 질문(REQ-715) — 아직 답하지 않은 마지막 FOLLOW면 첫 질문(그 라운드 질문을 골라 두었으면 그대로). ASK는 미리 고르지 않는다. */
export function openPick(log: QuestionLog, d: ChatDoc, picked: string | null): string | null {
  const last = log.rounds.at(-1);
  if (last?.step !== 'FOLLOW' || chatItems(d, log.rounds).at(-1)?.kind !== 'owl') return picked;
  return last.questions.some((x) => x.text === picked) ? picked : (last.questions[0]?.text ?? picked);
}

/**
 * 「「anchor」에 이어진 질문」 줄(REQ-716) — FOLLOW 라운드의 보이는 질문 anchor. ASK · anchor 없음이면 null.
 * 앞 글을 고쳐 구절이 사라져도 남는다(질문이 나온 까닭 · 2026-12-14 사용자 결정 ③) · 지난 FOLLOW 라운드에도 단다(Q6 (나)).
 */
export function aboutOf(log: QuestionLog, round: number, d: ChatDoc, focus: string | null): string | null {
  if (log.rounds[round]?.step !== 'FOLLOW') return null;
  const anchor = owlView(log, round, d, focus).shown?.anchor ?? null;
  return anchor === '' ? null : anchor;
}

/** 밑줄(REQ-716) — 마지막 라운드의 이어진 구절이 라운드 바로 앞 보이는 차례 글에 그대로 있을 때만 그 구간. */
export function hitOf(log: QuestionLog, d: ChatDoc, focus: string | null): { turn: number; start: number; end: number } | null {
  const last = log.rounds.length - 1;
  const anchor = last < 0 ? null : aboutOf(log, last, d, focus);
  if (anchor === null) return null;
  let turn = roundPos(log.rounds[last], d.turns.length) - 1;
  while (turn >= 0 && blank(d.turns[turn].text)) turn--;
  const start = turn >= 0 ? d.turns[turn].text.indexOf(anchor) : -1;
  return start < 0 ? null : { turn, start, end: start + anchor.length };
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

/** 보내기 켜짐(REQ-731) — 보통 입력칸에 글이 있고 기다리는 중이 아닐 때만. 고치는 중엔 보내기가 없다. */
export function canSend(p: { typed: string; waiting: boolean; target: Target }): boolean {
  return p.target === 'unsent' && !p.waiting && !blank(p.typed);
}

/** 도구 줄 힌트(설계 §5.4 문구 표) — 보내면 올빼미가 이어서 묻는가. 동의를 모르면 false로 넘긴다(약속하지 않는 쪽). */
export function toolHint(p: { editing: boolean; consent: boolean; offline: boolean; rounds: number; remainingToday: number }): string {
  if (p.editing) return '고친 내용은 바로 저장돼요';
  return p.consent && !p.offline && p.rounds < ROUNDS_MAX && p.remainingToday > 0 ? '보내면 올빼미가 이어서 물어요' : '보내면 쪽지에 이어 붙어요';
}

/** 입력칸 위 남은 횟수 알림(REQ-732) — 쪽지 상한이 하루 몫보다 먼저다. */
export function noticeFor(p: { rounds: number; remainingToday: number }): string | null {
  if (p.rounds >= ROUNDS_MAX) return '이 쪽지에서 받을 질문을 다 받았어요 — 이제 이어 쓰기만 돼요';
  if (p.rounds >= ROUNDS_MAX - 2) return `올빼미가 ${ROUNDS_MAX - p.rounds}번 더 물을 수 있어요`;
  if (p.remainingToday <= 3) return `오늘 올빼미에게 ${p.remainingToday}번 더 물을 수 있어요`;
  return null;
}

/**
 * 「질문 받기」 단추(REQ-733 · 734 — aiStep.aiButton을 대신한다). 입력칸이 비었고 마지막 항목이 내 차례이거나, 차례 0 · 라운드 0에 옮긴 문장만 있을 때.
 * 동의가 없으면 켜진다(동의 시트로) — 단 동의해도 못 부르는 단계(30자 미만 등)면 그 이유를 보인다. 8번이면 단추 없음(알림 줄이 말한다).
 */
export function askButton(
  d: ChatDoc,
  rounds: Round[],
  p: Parameters<typeof nextAi>[0] & { typed: string },
): { label: '질문 받기' | '꼬리 질문 받기'; enabled: boolean; hint: string | null } | null {
  if (!blank(p.typed) || p.rounds >= ROUNDS_MAX) return null;
  const last = chatItems(d, rounds).at(-1);
  const quoteOnly = d.turns.length === 0 && p.rounds === 0 && (p.quote ?? '').trim() !== '';
  if (last?.kind !== 'turn' && !quoteOnly) return null;
  const label = p.rounds === 0 ? '질문 받기' : '꼬리 질문 받기';
  const n = nextAi({ ...p, consent: true }); // 동의는 단추가 시트로 받는다 — 그 밖의 이유만 본다
  if ('step' in n) return { label, enabled: true, hint: null };
  if (n.reason === 'offline') return { label, enabled: false, hint: '인터넷에 연결된 뒤 쪽지를 다시 열면 켜져요' };
  if (n.reason === 'short') return { label, enabled: false, hint: '생각을 한두 문장 더 보내면 올빼미가 이어서 물어요' };
  return { label, enabled: false, hint: null };
}

/** 내 차례 VoiceOver(REQ-736) — 누르면 이어 쓰기(REQ-752). 고치기는 MineTurn의 작업 「고치기」(REQ-753) */
export const turnA11y = (label: string, text: string): { label: string; hint: string } => ({ label: `${label}, ${text}`, hint: '입력칸에서 이어 써요' });

/** 말로 쓰기는 입력칸 대상 끝에 붙인다 — 옮긴 문장 고치는 중엔 마이크가 없다(REQ-737). */
export const canDictate = (target: Target): boolean => target !== 'quote';

/** 고치는 중 머리 줄(REQ-749) — 차례 라벨뿐이다(질문 글자 0). 보통 입력칸이면 null. 빈 차례는 라벨이 없어 고치기 전 글(orig)로 찾는다. */
export function editHead(d: ChatDoc, rounds: Round[], t: Target, orig: string): string | null {
  if (t === 'unsent') return null;
  if (t === 'quote') return '책에서 옮긴 문장 고치는 중';
  const it = chatItems(withTyped(d, t, orig), rounds).find((x) => x.kind === 'turn' && x.index === t);
  return `${it?.kind === 'turn' ? it.label : '이어 쓴 생각'} 고치는 중`;
}

/** 입력칸 상한(REQ-720) = 상한 − 나머지를 이은 길이 − 빈 줄(나머지가 있으면 2). 지금 칸 글보다 작아지지 않는다. */
export function composerMax(d: ChatDoc, target: 'unsent' | number, limit: number): number {
  const rest = joinText(withTyped(d, target, ''));
  return Math.max(limit - rest.length - (rest === '' ? 0 : 2), typedOf(d, target, '').length);
}

/** 펼친 입력칸 높이(REQ-735 · U-490) = 내용 높이를 44 ~ 156으로 자른 값 · 고치는 중이면 undefined(flex: 1 — REQ-749).
 * 내용 높이는 숨은 거울 글(Composer)의 onLayout 높이 — 입력칸과 같은 위아래 여백을 담는다. */
export function composerHeight(content: number | null, editing: boolean): number | undefined {
  if (editing) return undefined;
  return Math.min(Math.max(content ?? 0, 44), 156);
}

/** 거울 글(U-490) = 입력칸 글 · 끝이 줄바꿈이면 공백 하나 — 빈 끝 줄은 Text가 높이를 재지 않는다. */
export function mirrorText(t: string): string {
  return t.endsWith('\n') ? `${t} ` : t;
}
