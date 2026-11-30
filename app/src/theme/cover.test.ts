import { coverColor, initialOf } from './cover';
import { cover } from './tokens';

// 시각 보충 §B T2(theme/에 둔다 — 회귀 벡터가 날 색이라 REQ-54 스캔 밖) — 천 표지는 웹 books/pure.ts와 같은 해시(제목 → 팔레트 12색). 값은 웹 해시로 계산한 회귀 벡터다.

test("REQ-50 · coverColor('데미안')은 #4F5A2E · coverColor('미움받을 용기')는 #2F4B3A · 빈 제목은 #7A2E28이다", () => {
  expect(coverColor('데미안')).toBe('#4F5A2E');
  expect(coverColor('미움받을 용기')).toBe('#2F4B3A');
  expect(coverColor('')).toBe('#7A2E28');
});

test("REQ-50 · coverColor('성')은 #8B4727이다(12색 중 6번째 — 2026-11-30 #A0522D에서 어둡게 바꿨다)", () => {
  expect(coverColor('성')).toBe('#8B4727');
  expect(cover.palette[5]).toBe('#8B4727');
});

// 글자 자리 배경(언어 1.7.1 — 표지 색 위에 160° 빛 + 가로 결이 겹친다). 160° 빛은 왼쪽 위 흰 12% → 42%에서 0 → 오른쪽 아래 검정 16%.
// 세로 조판 글자가 가장 왼쪽 위로 오는 자리 = 3단(0.16w × 1.25 × 3)의 왼쪽 위 (0.25w, 0.115h) — 기울기 길이 위치 0.142라 흰 7.94%.
// 거기에 가로 결 흰 3.5% 줄이 겹친 화소가 가장 밝다(세로 결 검정 7%는 어둡게만 한다 · 1 : 1.45라 크기와 무관). S는 가로 결이 2%라 더 어둡다.
const TEXT_SPOT_LIGHT = 0.12 * (1 - 0.142 / 0.42);
const GRAIN_LIGHT = 0.035;
function luminance([r, g, b]: number[]): number {
  const lin = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const over = (c: number[], white: number) => c.map((v) => v * (1 - white) + 255 * white);
const ratio = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const atTextSpot = (face: string) => ratio(over(over(rgb(face), TEXT_SPOT_LIGHT), GRAIN_LIGHT), rgb(cover.fg));

test('1.7.1 · 표지 12색 모두 표지 글자와 4.5 이상 — 160° 빛 + 결 가로줄이 겹친 글자 자리에서(옛 #A0522D 3.95는 잡힌다)', () => {
  expect(cover.palette.filter((c) => atTextSpot(c) < 4.5)).toEqual([]);
  expect(Math.round(atTextSpot('#A0522D') * 100) / 100).toBe(3.95); // 양성 대조 — 사용자 결정(2026-11-30) 전 값
  expect(atTextSpot('#8B4727')).toBeGreaterThanOrEqual(4.5);
});

test('REQ-50 · 표지 이니셜은 앞뒤 공백을 뺀 첫 글자이고 빈 제목은 ?이다', () => {
  expect(initialOf('  데미안')).toBe('데');
  expect(initialOf('   ')).toBe('?');
});
