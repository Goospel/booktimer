// 공부 배치(앱 UI 개편 U4 — 언어 3.10 · REQ-457): 폭 1144 이상이면 측정 전 두 칸 [하우징 640 | 공부 서재] · 측정 중 하우징 640 가운데. 그 아래는 한 단(readColumn).
// 큰 시계(언어 1.3.2 — Mono 104 · 자간 −2.5)는 한 줄이다 — 넘치면 폭에 맞춰 줄인다(시안 G-study clockFit).
import { layout } from '../theme/tokens';

const OUTER = 48;
const HOUSING = 640;
const GAP = 48;
const SHELF_MAX = 480;

export type StudyLayout = { cols: 1 } | { cols: 2; outer: 48; housing: 640; gap: 48; shelf: number; width: number };

/** width = 두 칸 묶음의 폭(바깥 48 포함) — 화면보다 좁으면(서재 480 상한) 화면이 가운데에 둔다 */
export function studyLayout(width: number): StudyLayout {
  if (width < layout.studyTwoCol) return { cols: 1 };
  const shelf = Math.min(SHELF_MAX, width - OUTER * 3 - HOUSING);
  return { cols: 2, outer: OUTER, housing: HOUSING, gap: GAP, shelf, width: OUTER * 3 + HOUSING + shelf };
}

/** Plex Mono 한 자 폭(0.6em) − 자간 2.5 — 큰 시계 104의 한 자리 */
const CHAR_W = 104 * 0.6 - 2.5;

/** 큰 시계 배율(≤ 1) — 칸 폭에 그 글이 한 줄로 들어가게. 폭을 아직 모르면(0) 1 */
export function clockFit(width: number, label: string): number {
  if (width <= 0) return 1;
  return Math.min(1, width / (label.length * CHAR_W));
}
