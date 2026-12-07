// 움직임 값(언어 1.8) — 설정 객체만 돌려준다(순수 · reanimated import 0). reanimated를 부르는 곳은 lib/animate.ts 하나(계획 D15).
// 앱 스프링 = withSpring({ mass: 1, stiffness: ω², damping: 2ζω }) · ω = 2π / response.

const SPRINGS = {
  press: [0.22, 1.0], // 키 눌림
  needle: [0.28, 0.78], // 바늘 앉음 · 다이얼 지시 되돌림
  plate: [0.32, 1.0], // 라벨 교체 · 숫자 굴림 · 등장 · 알림 · 상태 교대
  tape: [0.18, 1.0], // 테이프 1초
  tabMinimize: [0.4, 1.0],
  accessory: [0.45, 0.9],
  sheetUp: [0.42, 0.92], // 키보드 올라옴 근사
  detent: [0.38, 0.88], // 목표 다이얼 칸 맞춤
  sheetDown: [0.35, 1.0], // 키보드 내려감 근사
  menu: [0.32, 0.85],
  zoomOpen: [0.5, 0.92],
  zoomClose: [0.42, 0.95],
} as const satisfies Record<string, readonly [response: number, zeta: number]>;

export type SpringName = keyof typeof SPRINGS;
// overshootClamping = 목표를 넘는 프레임에 목표로 끝낸다(공부 층 정착 — 층 끝 = 화면 끝이라 넘으면 너머가 비친다)
export type SpringConfig = { stiffness: number; damping: number; mass: 1; overshootClamping?: boolean };

export function springOf(name: SpringName): SpringConfig {
  const [response, zeta] = SPRINGS[name];
  const omega = (2 * Math.PI) / response;
  return { stiffness: omega * omega, damping: 2 * zeta * omega, mass: 1 };
}

/** 짧은 전환(스프링 아님 — 언어 1.8): 눌림 덮개 opacity */
export const PRESS_FADE_MS = 120;

export type Transition =
  | { type: 'spring'; config: SpringConfig }
  | { type: 'timing'; duration: number; easing: 'linear' }
  | { type: 'instant' };

/** 움직임 줄이기면 transform은 끝 값으로 바로 · opacity는 150ms linear(언어 1.8 · REQ-435) */
export function transitionFor(name: SpringName, o: { reduced: boolean; prop: 'transform' | 'opacity' }): Transition {
  if (!o.reduced) return { type: 'spring', config: springOf(name) };
  return o.prop === 'transform' ? { type: 'instant' } : { type: 'timing', duration: 150, easing: 'linear' };
}

/** 대기 ↔ 측정 중 두 겹 교대 거리(언어 1.7-2 측정 키 · 1.7-10 작은 글 · 1.7-9 판독값은 제자리) — 대기 겹은 위로 out만큼 나가고 측정 중 겹은 아래 in에서 0으로 */
export const SWAP = { key: { out: 10, in: 10 }, caption: { out: 6, in: 8 }, still: { out: 0, in: 0 } } as const;
export type SwapDist = { readonly out: number; readonly in: number };

/** 겹의 translateY — t = 측정 중 쪽 진행(0 대기 · 1 측정 중). useAnimatedStyle 안에서 부르므로 worklet */
export function swapY(layer: 'idle' | 'run', t: number, d: SwapDist): number {
  'worklet';
  return layer === 'idle' ? 0 - d.out * t : d.in * (1 - t); // 0 − : 쉴 때 −0이 아니라 0
}
