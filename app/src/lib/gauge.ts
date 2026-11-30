// 홈 계기 정지 그림의 판정(언어 1.7-6 · 7 · 10 · 11 · 1.10 — 시안 G-home.dc.html 395~401 · 427행). 화면 · 부품은 이 결과를 그대로 그린다.
// 그리는 조건은 goalParts 하나를 따른다 — 안 읽은 날(측정 전 · 1분 미만)엔 today · streak가 없다(REQ-453).
import { dateLabel } from './format';
import { type GoalProgress, goalParts, textChunks } from './goalProgress';

type GoalArgs = { progress: GoalProgress; goal: number; measuring: boolean };

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

/** 홈 머리 날짜 — 「11월 19일 목요일」(dateLabel 꼴 + 요일 · 기기 시간대, REQ-455) */
export function headerDateLabel(now: number): string {
  const d = new Date(now);
  return `${dateLabel(d)} ${WEEKDAY[d.getDay()]}요일`;
}

/** 다이얼 칸 수(고정 — 언어 1.7-6). 한 칸 = 하루 목표 ÷ 6 */
const DIAL = 6;

export type DialSegment = { fill: 'ink' | 'empty'; signal: boolean };

/** 다이얼 여섯 칸 — 목표가 없거나 안 읽은 날이면 null(칸째 없다). 넘치면 여섯 칸 ink · 지금 차는 칸은 측정 중에만 signal */
export function dialSegments(todaySeconds: number, goal: number, measuring: boolean): DialSegment[] | null {
  if (goal <= 0 || (!measuring && todaySeconds < 60)) return null;
  const filled = Math.min(Math.floor((todaySeconds * DIAL) / goal), DIAL); // 곱하고 나눈다 — 목표 ÷ 6의 소수 자리를 피한다
  return Array.from({ length: DIAL }, (_, i) => ({ fill: i < filled ? 'ink' : 'empty', signal: measuring && i === filled }));
}

/**
 * 연속 표식 — 지난 막대 = 보일 연속에서 오늘 몫(채웠으면 1)을 뺀 수 · 12개까지 · 오늘 막대 = 채움 / 측정 중 signal / 빈. goalParts().streak가 없으면 null
 * 서버 goalStreak은 끝난 몫으로 오늘을 채웠으면 오늘부터 센다 — 서버 값이 아니라 보일 연속(goalProgress)에서 거꾸로 내야 막대 수 = 글자 숫자다(리뷰 I-1)
 */
export function streakBars(p: GoalArgs): { past: number; today: 'empty' | 'signal' | 'filled'; text: string } | null {
  const text = goalParts(p).streak;
  if (!text) return null;
  const today = p.progress.filled ? 'filled' : p.measuring ? 'signal' : 'empty';
  return { past: Math.min(Math.max(p.progress.streak - (p.progress.filled ? 1 : 0), 0), 12), today, text };
}

/** 1초 = 8pt · 1분 = 480pt(언어 1.7-7) */
const SEC_PT = 8;
const MIN_PT = 60 * SEC_PT;

/**
 * 테이프 창 — 지금 분 −1 ~ +2의 분 숫자(띠 안 x) · 0분 왼쪽 비움 · 목표 분 눈금(측정 중 · 목표가 있고 창 안일 때만).
 * shift = 띠를 바늘 자리에서 옮길 거리 — 지금 분의 1분 눈금이 바늘 왼쪽 초 × 8에 선다(시안 tapeX)
 */
export function tapeWindow(todaySeconds: number, goal: number, measuring: boolean) {
  const s = Math.max(0, Math.floor(todaySeconds));
  const minute = Math.floor(s / 60);
  const labels = [0, 1, 2, 3]
    .map((i) => ({ minute: minute - 1 + i, x: i * MIN_PT }))
    .filter((l) => l.minute >= 0)
    .map((l) => ({ ...l, goal: measuring && goal > 0 && l.minute * 60 === goal }));
  return { labels, blankLeft: minute === 0, shift: -(MIN_PT + (s % 60) * SEC_PT) };
}

/** 판독값 밑 작은 글 조각 — textChunks 그대로 · 「 / 」가 있을 때만 첫 조각을 ink 500(언어 1.7-10) */
export function smallTextParts(text: string): { text: string; strong: boolean }[] {
  const chunks = textChunks(text);
  return chunks.map((t, i) => ({ text: t, strong: chunks.length > 1 && i === 0 }));
}
