// 쪽지 「쓰는 모드」(언어 3.4 쓰는 모드 규칙 넷 · 대안 b — 사용자 결정 2026-11-20). 화면 배치는 이 결과에서만 나온다.
// 글 길이 · 치는 중은 입력에 없다 — 키보드가 오르내릴 때 한 번 바뀌고, 글자를 치는 동안은 아무것도 바뀌지 않는다(REQ-460).

export type WriteFocus = 'thought' | 'quote' | null;
export type WriteInput = {
  keyboard: boolean;
  /** 포커스 칸 — 키보드가 내려간 뒤 남은 값은 읽지 않는다 */
  focus: WriteFocus;
  hasQuoteField: boolean;
  /** 띠에 고른 질문이 있다 */
  picked: boolean;
  rounds: number;
  waiting: boolean;
};
export type WriteMode = { pane: boolean; band: 'full' | 'compact'; quote: 'full' | 'line' | 'none'; aiKey: 'ink' | 'outline' };

export function writeMode(p: WriteInput): WriteMode {
  return {
    // ② 판 = 받은 질문 ∨ 기다림(REQ-458) — 고른 질문도 받은 것이다(서버 판 없이 연 쪽지는 rounds를 모른다)
    pane: p.rounds > 0 || p.waiting || p.picked,
    // ③ 쓰는 띠 = 키보드 ∧ 고른 질문(앉을 질문이 없으면 112 그대로 — B5)
    band: p.keyboard && p.picked ? 'compact' : 'full',
    // ④ 접힌 줄 = 생각 포커스(키보드가 있을 때)
    quote: !p.hasQuoteField ? 'none' : p.keyboard && p.focus === 'thought' ? 'line' : 'full',
    // 쓰는 동안 AI 키는 보조 재료로 물러난다(M9 — 사용자 결정 2026-11-19)
    aiKey: p.keyboard ? 'outline' : 'ink',
  };
}

/** 판 0의 원고 끌어올림 = 띠 높이 − 캡션 아래끝. captionY는 onLayout y(부모 Layer의 위 안쪽 여백 12를 이미 담는다) · 아직 안 쟀으면 null */
export function liftOf(bandH: number, captionY: number, captionH: number): number | null {
  return bandH > 0 && captionH > 0 ? bandH - (captionY + captionH) : null;
}

/** 접힌 줄의 VoiceOver 라벨 — 화면 글은 한 줄 말줄임이어도 라벨은 전체 글(REQ-461) */
export function quoteLineLabel(quote: string): string {
  return quote.trim() === '' ? '책에서 옮긴 문장' : `책에서 옮긴 문장: ${quote}`;
}
