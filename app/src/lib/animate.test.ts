// 어댑터가 Reanimated의 「시스템 줄이기」에 한 번 더 꺼지지 않는가(REQ-435) — transitionFor가 이미 줄이기 규칙을 적용했다.
// 시스템 줄이기가 켜진 채로 reanimated를 처음 불러야 한다(require 전에 둔다 — import는 끌어올려져 쓰지 않는다).
(global as unknown as { _REANIMATED_IS_REDUCED_MOTION: boolean })._REANIMATED_IS_REDUCED_MOTION = true;
const { makeMutable } = require('react-native-reanimated') as typeof import('react-native-reanimated');
const { animateTo } = require('./animate') as typeof import('./animate');

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('REQ-435 · 시스템 줄이기가 켜져도 opacity 150ms linear는 건너뛰지 않는다(48ms 뒤 0.32 — 건너뛰면 1)', () => {
  const sv = makeMutable(0);
  animateTo(sv, 1, { type: 'timing', duration: 150, easing: 'linear' });
  jest.advanceTimersByTime(48);
  expect(sv.value).toBeCloseTo(0.32, 2);
});

test('REQ-562 · animateTo — 놓은 속도를 잇는다(0.4 → 1 스프링 · 32ms 뒤 velocity 3이 velocity 0보다 1에 가깝다 — 속도를 버리면 둘이 같다)', () => {
  const cfg = { stiffness: 385, damping: 39, mass: 1 } as const;
  const flung = makeMutable(0.4);
  const still = makeMutable(0.4);
  animateTo(flung, 1, { type: 'spring', config: cfg }, 3);
  animateTo(still, 1, { type: 'spring', config: cfg });
  jest.advanceTimersByTime(32);
  expect(flung.value).toBeGreaterThan(still.value + 0.01);
});

test('REQ-562 · animateTo — overshootClamping이면 목표 바로 앞에서 빠르게 놓아도 목표를 넘지 않는다 — 끄면 넘는다(대조 · 개정 2 검토 I1)', () => {
  const cfg = { stiffness: 385, damping: 39, mass: 1 } as const;
  const on = makeMutable(0.95);
  const off = makeMutable(0.95);
  animateTo(on, 1, { type: 'spring', config: { ...cfg, overshootClamping: true } }, 4); // 여는 정착 도중 다시 잡아(p 0.95) 공부 쪽으로 튕긴 꼴
  animateTo(off, 1, { type: 'spring', config: cfg }, 4);
  let maxOn = 0;
  let maxOff = 0;
  for (let i = 0; i < 30; i++) {
    jest.advanceTimersByTime(16);
    maxOn = Math.max(maxOn, on.value);
    maxOff = Math.max(maxOff, off.value);
  }
  expect(maxOff).toBeGreaterThan(1.02); // 대조 — 하니스가 넘침을 잰다(실측 1.0412)
  expect(maxOn).toBe(1);
  expect(on.value).toBe(1);
});
