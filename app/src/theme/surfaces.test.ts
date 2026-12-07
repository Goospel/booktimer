import { palette } from './tokens';
import { edgeShade, fade, fadeBottom, grain, shadow, tapeTicks, type FadeSide, type ShadowLayer } from './surfaces';

// 앱 UI 개편 U2a — 그림자 · 가장자리 페이드 · 천 결 문자열(언어 1.6 · 1.7-26 · 1.7.1). 렌더(겹 · inset이 실제로 보이는가)는 기기 D1 U-267.
// 여기서는 렌더와 무관하게 틀릴 수 있는 둘만 본다 — 모드를 잘못 고른 바탕색 · 겹 수와 크기 목록이 어긋난 결 타일.

const LAYERS: ShadowLayer[] = ['housing', 'fill', 'key', 'pressed', 'cover', 'lamp'];
const SIDES: FadeSide[] = ['top', 'nav', 'bottom', 'left', 'right', 'rollTop', 'rollBottom'];
/** 하우징(bg2) 안 덮개 — 테이프 양 끝 · 판독값 자리 위아래(U3a-2) */
const ON_HOUSING: FadeSide[] = ['left', 'right', 'rollTop', 'rollBottom'];

test('가장자리 페이드는 그 모드의 바탕색으로 만든다 — 위 · 내비 가림 · 아래 = bg, 테이프 양 끝 · 판독값 위아래 = bg2(다른 모드 색이 섞이면 잡힌다)', () => {
  for (const s of ['light', 'dark'] as const) {
    const other = palette[s === 'light' ? 'dark' : 'light'];
    for (const side of SIDES) {
      const tone = ON_HOUSING.includes(side) ? palette[s].bg2 : palette[s].bg;
      const g = fade(s, side);
      expect(g).toContain(tone);
      expect(g).toContain(`${tone}00`); // 같은 색의 투명 끝 — 'transparent'(검정 투명)로 가면 가운데가 회색으로 탁해진다
      expect(g).not.toContain(other.bg);
      expect(g).not.toContain(other.bg2);
    }
  }
});

test('그림자 층은 두 모드 모두 있고 서로 다르다(언어 1.6)', () => {
  for (const layer of LAYERS) {
    expect(shadow('light', layer)).toMatch(/px/);
    expect(shadow('dark', layer)).toMatch(/px/);
    expect(shadow('light', layer)).not.toBe(shadow('dark', layer));
  }
});

test('천 결은 겹 수 = backgroundSize 수 = backgroundRepeat 수 — S는 결 하나를 덜 쓴다(1.7.1 개정 3 AD2)', () => {
  const count = (g: ReturnType<typeof grain>) => [
    g.backgroundImage.split('linear-gradient(').length - 1,
    g.backgroundSize.split(',').length,
    g.backgroundRepeat.split(',').length,
  ];
  expect(count(grain('M'))).toEqual([3, 3, 3]);
  expect(count(grain('S'))).toEqual([2, 2, 2]);
});

test('테이프 눈금은 타일 셋(1분 ink · 10초 text2 · 1초 tick1) — 겹 수 = 크기 수 = 반복 수 = 자리 수 · 그 모드 색(언어 1.7-7)', () => {
  for (const s of ['light', 'dark'] as const) {
    const t = tapeTicks(s);
    const layers = t.backgroundImage.split('linear-gradient(').length - 1;
    expect([layers, t.backgroundSize.split(',').length, t.backgroundRepeat.split(',').length, t.backgroundPosition.split(',').length]).toEqual([3, 3, 3, 3]);
    expect(t.backgroundSize).toBe('480px 20px, 80px 12px, 8px 6px');
    const [ink, ten, one] = t.backgroundImage.split('), linear-gradient(');
    expect(ink).toContain(palette[s].ink);
    expect(ten).toContain(palette[s].text2);
    expect(one).toContain(palette[s].tick1);
    expect(t.backgroundImage).not.toContain(palette[s === 'light' ? 'dark' : 'light'].ink);
  }
});

// 공부 층(설계 2026-12-04 study-swipe-switch 5.3 · 시안 G-study 63 · G-switch 61) — 틀릴 수 있는 것(모드 · 방향 · 투명 끝)만 본다. 시안 값 글자는 베끼지 않는다(다크 잠정 — U-380)
test('REQ-571 · fadeBottom — 그 모드의 바탕색으로 만든다: 위 끝은 같은 색 투명 · solidFrom(34)px에서 바탕 · 다른 모드 색 0', () => {
  for (const s of ['light', 'dark'] as const) {
    const { bg } = palette[s];
    const g = fadeBottom(s, 34);
    expect(g).toContain('to bottom');
    expect(g).toContain(`${bg}00 0px`);
    expect(g).toContain(`${bg} 34px`);
    expect(g).not.toContain(palette[s === 'light' ? 'dark' : 'light'].bg);
  }
});

test('REQ-580 · edgeShade — 두 모드 모두 있고 서로 다르다 · 왼쪽(층 쪽)이 진하고 오른쪽 끝은 같은 색 알파 0', () => {
  expect(edgeShade('light')).not.toBe(edgeShade('dark'));
  for (const s of ['light', 'dark'] as const) {
    const m = /^linear-gradient\(to right, rgba\((\d+,\d+,\d+),(\.\d+)\), rgba\((\d+,\d+,\d+),0\)\)$/.exec(edgeShade(s));
    expect(m).not.toBeNull();
    expect(m![3]).toBe(m![1]); // 같은 색의 투명 끝 — 다른 색으로 가면 가운데가 탁해진다
    expect(Number(m![2])).toBeGreaterThan(0);
  }
});
