import { blurhashAverage, decode83, neutralWash, oklchOf, washAt, washOf } from './wash';
import { cover, palette } from './tokens';

// 씻김(언어 2절 · 1.2.2) — 기대값이 hex라 theme/ 안에 둔다(cover.test.ts 선례 · REQ-54 스캔 밖). 값은 계획 17절 · wash.mjs와 같은 OKLCH 식으로 계산했다.

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const round2 = (x: number) => Math.round(x * 100) / 100;
const minOver = (washes: string[], fg: string) => Math.min(...washes.map((w) => contrast(fg, w)));
const all = (L: number, C: number) => cover.palette.map((c) => washAt(c, L, C));
const RGB8 = 0.002; // 8비트로 반올림한 뒤 다시 잰 채도는 상한을 조금 넘을 수 있다(0.0249 · 0.0451)

test('REQ-454 · washOf — 시안 예 b1 · b2(라이트 · 다크)', () => {
  expect(washOf('#2E3F66', 'light')).toBe('#DBE3F4');
  expect(washOf('#2E3F66', 'dark')).toBe('#141D33');
  expect(washOf('#4F5A2E', 'light')).toBe('#E0E6D4');
  expect(washOf('#4F5A2E', 'dark')).toBe('#1B2107');
});

test('REQ-454 · washOf — 표지 12색 전부 ink · text2 4.5 이상(라이트 · 다크) · 양성 대조: 명도 라이트 0.85 · 다크 0.36 견본은 text2 4.28 · 4.08로 잡힌다', () => {
  for (const scheme of ['light', 'dark'] as const) {
    const w = cover.palette.map((c) => washOf(c, scheme));
    expect(minOver(w, palette[scheme].ink)).toBeGreaterThanOrEqual(4.5);
    expect(minOver(w, palette[scheme].text2)).toBeGreaterThanOrEqual(4.5);
  }
  expect(round2(minOver(all(0.915, 0.024), palette.light.text2))).toBe(5.26);
  expect(round2(minOver(all(0.235, 0.045), palette.dark.text2))).toBe(6.28);
  expect(round2(minOver(all(0.85, 0.024), palette.light.text2))).toBe(4.28);
  expect(round2(minOver(all(0.36, 0.045), palette.dark.text2))).toBe(4.08);
});

test('REQ-454 · 라이트 씻김 명도는 bg보다 낮다(0.915 < 0.933) · 다크는 bg보다 밝다 — 0.950 견본은 잡힌다', () => {
  const bgL = oklchOf(palette.light.bg).L;
  expect(round2(bgL)).toBe(0.93);
  const light = cover.palette.map((c) => oklchOf(washOf(c, 'light')).L);
  expect(Math.max(...light)).toBeLessThan(bgL);
  expect(Math.max(...all(0.95, 0.024).map((w) => oklchOf(w).L))).toBeGreaterThan(bgL); // 양성 대조 — 초판 0.950
  const dark = cover.palette.map((c) => oklchOf(washOf(c, 'dark')).L);
  expect(Math.min(...dark)).toBeGreaterThan(oklchOf(palette.dark.bg).L);
});

test('REQ-454 · 채도는 상한 이하(라이트 0.024 · 다크 0.045 따로) — 초판 0.032 견본 · 라이트에 다크 상한을 쓴 견본은 잡힌다', () => {
  const maxC = (ws: string[]) => Math.max(...ws.map((w) => oklchOf(w).C));
  expect(maxC(cover.palette.map((c) => washOf(c, 'light')))).toBeLessThanOrEqual(0.024 + RGB8);
  expect(maxC(cover.palette.map((c) => washOf(c, 'dark')))).toBeLessThanOrEqual(0.045 + RGB8);
  expect(maxC(all(0.95, 0.032))).toBeGreaterThan(0.024 + RGB8);
  expect(maxC(all(0.915, 0.045))).toBeGreaterThan(0.024 + RGB8);
});

test('REQ-454 · 씻김은 표지와 같은 색상각이다(b1 남색 · b2 올리브 — 5° 안)', () => {
  for (const c of ['#2E3F66', '#4F5A2E']) {
    for (const scheme of ['light', 'dark'] as const) {
      const d = Math.abs(oklchOf(c).h - oklchOf(washOf(c, scheme)).h);
      expect(Math.min(d, 360 - d)).toBeLessThan(5);
    }
  }
});

test('REQ-472 · 평균색을 못 구한 사진 표지 = 바탕 색조 씻김 #E1E3E5 · #1D1E1F(bg를 같은 함수에 넣은 값)', () => {
  expect(neutralWash('light')).toBe('#E1E3E5');
  expect(neutralWash('dark')).toBe('#1D1E1F');
  expect(neutralWash('light')).toBe(washOf(palette.light.bg, 'light'));
});

test('REQ-472 · blurhashAverage — README 예의 DC = #979695 · 1×1 「0097?*」 = #4F5A2E · 6자 미만 · 표 밖 글자 · 빈 값은 null · 양성 대조: 한 자리 밀린 slice(1, 5)는 다른 색', () => {
  const readme = 'LEHV6nWB2yk8pyo0adR*.7kCMdnj';
  expect(blurhashAverage(readme)).toBe('#979695');
  expect(blurhashAverage('0097?*')).toBe('#4F5A2E');
  expect(blurhashAverage('0097?')).toBeNull();
  expect(blurhashAverage('0097 *')).toBeNull();
  expect(blurhashAverage('0097?*가')).toBeNull();
  expect(blurhashAverage(null)).toBeNull();
  expect(blurhashAverage(undefined)).toBeNull();
  const shifted = decode83(readme.slice(1, 5));
  const hex = `#${[shifted >> 16, (shifted >> 8) & 255, shifted & 255].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  expect(hex).not.toBe('#979695');
});
