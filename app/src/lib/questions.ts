// 올빼미 차례의 고르기(PR-H 사양 REQ-137 · 139 — 여백 채팅 PR-3에서 띠 · 시트 함수는 은퇴했다 · 설계 2026-12-13 §5.4).
import type { Question } from '../api/types';

/** 질문을 고르면 칸에 넘기는 패치 — focus뿐이다. 입력칸 · 차례 · 옮긴 문장으로 가는 키는 없다(REQ-221 · D16 — AI는 질문만). */
export function pickPatch(q: Question): { focus: string } {
  return { focus: q.text };
}

/** 고른 질문(글자가 같으면) — 올빼미 차례의 radio 점. */
export function isPicked(q: Question, focus: string | null): boolean {
  return focus !== null && q.text === focus;
}
