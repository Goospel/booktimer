// 서재 목표 시트 가로 눈금 다이얼(언어 3.5 · 1.9) — 스크롤 자리 ↔ 칸(순수). 칸 0의 가운데가 자리 0에서 바늘 밑에 선다(양옆 여백 = 반 폭 − 반 칸).

/** 칸 폭(pt) — snapToInterval과 같다 */
export const DIAL_CELL = 72;

/** 스크롤 자리 → 칸(반 칸이면 다음 칸 · 양 끝 너머 튕김은 끝 칸) */
export const dialIndex = (offsetX: number, cell: number, count: number): number => Math.min(count - 1, Math.max(0, Math.round(offsetX / cell)));

export const dialOffset = (index: number, cell: number): number => index * cell;

/** 처음 칸 = 지금 목표 칸 — 목록 밖 값(웹에서 넣은 목표)은 가장 가까운 칸(같으면 앞) */
export function startIndex(seconds: number[], current: number): number {
  return seconds.reduce((best, s, i) => (Math.abs(s - current) < Math.abs(seconds[best] - current) ? i : best), 0);
}
