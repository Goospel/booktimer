import { springOf, SWAP, swapY, transitionFor } from './motion';

// 언어 1.8 — response · ζ 쌍을 Reanimated withSpring(mass 1 · stiffness = (2π/response)² · damping = 4πζ/response)으로

test('REQ-448 · 스프링 표 — 누름 816 · 57.1 · 바늘 504 · 35.0 · 판 386 · 39.3 · 테이프 1218 · 69.8(소수 첫째 자리)', () => {
  const want: [Parameters<typeof springOf>[0], number, number][] = [
    ['press', 816, 57.1],
    ['needle', 504, 35.0],
    ['plate', 386, 39.3],
    ['tape', 1218, 69.8],
    ['detent', 273, 29.1],
    ['zoomOpen', 158, 23.1],
  ];
  for (const [name, stiffness, damping] of want) {
    const s = springOf(name);
    expect(Math.round(s.stiffness)).toBe(stiffness);
    expect(Math.round(s.damping * 10) / 10).toBe(damping);
    expect(s.mass).toBe(1);
  }
});

test('REQ-435 · 움직임 줄이기면 transform은 끝 값 · opacity는 150ms linear · 줄이기가 아니면 스프링', () => {
  expect(transitionFor('plate', { reduced: true, prop: 'transform' })).toEqual({ type: 'instant' });
  expect(transitionFor('plate', { reduced: true, prop: 'opacity' })).toEqual({ type: 'timing', duration: 150, easing: 'linear' });
  expect(transitionFor('needle', { reduced: false, prop: 'transform' })).toEqual({ type: 'spring', config: springOf('needle') });
  expect(transitionFor('plate', { reduced: false, prop: 'opacity' })).toEqual({ type: 'spring', config: springOf('plate') });
});

// 두 겹 교대(언어 1.7-2 측정 키 위아래 10 · 1.7-10 작은 글 6 / 8 · 1.7-9 판독값 제자리) — 대기 겹은 위로 나가고 측정 중 겹은 아래에서 들어온다
test('1.7-2 · 1.7-10 · swapY — 쉴 때 두 겹 다 0 · 대기 겹은 위로 out · 측정 중 겹은 아래 in에서 · 거리 표', () => {
  expect(SWAP).toEqual({ key: { out: 10, in: 10 }, caption: { out: 6, in: 8 }, still: { out: 0, in: 0 } });
  const d = SWAP.caption;
  expect(swapY('idle', 0, d)).toBe(0); // 대기 — 제자리
  expect(swapY('run', 0, d)).toBe(8); // 대기 — 측정 중 겹은 아래 8에 숨어 있다
  expect(swapY('idle', 1, d)).toBe(-6); // 측정 중 — 대기 겹은 위 6으로 나갔다
  expect(swapY('run', 1, d)).toBe(0); // 측정 중 — 제자리
  expect(swapY('run', 0.5, SWAP.key)).toBe(5);
  expect(Math.abs(swapY('idle', 1, SWAP.still))).toBe(0); // 판독값은 자리를 옮기지 않는다
});
