// 홈 ↔ 공부 밀어 바꾸기(설계 2026-12-04 study-swipe-switch 9절 1 · 2 · 3) — 진행 · 정착 · 놓는 속도 · 열림 가게 · 첫 사용 안내.
// 값은 시안 G-switch(417-420 · 445-463 · 550)가 정했다. 끌기 콜백 · 효과의 연결은 하니스가 돌리지 않는다 — 소스 가드(forbidden)가 잠근다.
import {
  backdropOf,
  type Card,
  cardTransform,
  ez,
  HINT_DAYS,
  hintLearned,
  hintSeen,
  hintVisible,
  homeCard,
  learnedBy,
  parseHint,
  progressOf,
  releaseVelocity,
  SAMPLE_MS,
  settleFor,
  studyCard,
  studySwitch,
  SWITCH_SLOP,
  switchTarget,
} from './studySwitch';

const W = 400;
const DAY = 86_400_000;

// 시안 417 · 538 값 — 바꾸려면 상수와 이 줄을 함께 고친다
test('REQ-563 · 활성 문턱 SWITCH_SLOP = 10pt · 표본 창 SAMPLE_MS = 24ms(시안 값)', () => {
  expect(SWITCH_SLOP).toBe(10);
  expect(SAMPLE_MS).toBe(24);
});

// ── 1. 진행 · 정착 ──
test('REQ-561 · progressOf — 홈(0)에서 활성 뒤 오른쪽으로 폭의 1/4이면 0.25 · 왼쪽으로 밀면 0에 머문다 · 폭을 넘겨 밀어도 1 · 폭 0이면 잡은 값 그대로', () => {
  expect(progressOf(0, 100, 0, W)).toBe(0.25);
  expect(progressOf(0, -100, 0, W)).toBe(0);
  expect(progressOf(0, 900, 0, W)).toBe(1);
  expect(progressOf(0.3, 100, 0, 0)).toBe(0.3);
});

test('REQ-562 · progressOf — 공부(1)에서 왼쪽으로 1/4이면 0.75 · 오른쪽으로 밀면 1에 머문다 · 되돌아가는 도중(0.6)에 다시 잡으면 0.6에서 잇는다', () => {
  expect(progressOf(1, -100, 0, W)).toBe(0.75);
  expect(progressOf(1, 100, 0, W)).toBe(1);
  expect(progressOf(0.6, 0, 0, W)).toBe(0.6);
  expect(progressOf(0.6, -40, 0, W)).toBeCloseTo(0.5, 10);
});

test('REQ-562 · progressOf — 활성 순간(이동 = 활성 때 값 · ±10 둘 다)엔 잡은 값(0.5) 그대로 — 활성 문턱만큼 튀지 않는다', () => {
  expect(progressOf(0.5, 10, 10, W)).toBe(0.5);
  expect(progressOf(0.5, -10, -10, W)).toBe(0.5);
});

test('REQ-561 · switchTarget — 정확히 절반은 제자리(독서) · 0.5001이면 공부 · 501pt/s면 0.05에서도 공부 · −501pt/s면 0.95에서도 독서 · ±500은 던짐이 아니라 거리로', () => {
  expect(switchTarget(0.5, 0)).toBe(0);
  expect(switchTarget(0.5001, 0)).toBe(1);
  expect(switchTarget(0.05, 501)).toBe(1);
  expect(switchTarget(0.95, -501)).toBe(0);
  expect(switchTarget(0.3, 500)).toBe(0);
  expect(switchTarget(0.7, -500)).toBe(1);
  // 속도가 먼저 — p 0.6에서 왼쪽으로 600이면 닫힘(결정 5)
  expect(switchTarget(0.6, -600)).toBe(0);
});

test('REQ-561 · switchTarget — 짧은 튕김(진행 0.03 · 600pt/s)은 공부(의도한 민감도를 잠근다 — 바꾸려면 상수를 고친다)', () => {
  expect(switchTarget(0.03, 600)).toBe(1);
});

test('REQ-561 · releaseVelocity — 표본이 있으면 그 속도 · 없으면 손 댄 뒤 80ms 미만만 손 전체 평균 · 100ms 이상 멈췄다 놓으면 0(경계 99/100 · 80)', () => {
  expect(releaseVelocity(true, 10, 200, 700, 300)).toBe(700); // 마지막 표본 10ms 뒤
  expect(releaseVelocity(true, 50, 50, null, 900)).toBe(900); // 표본 없음 · 50ms 손
  expect(releaseVelocity(true, 120, 120, null, 900)).toBe(0); // 천천히 짧게 끈 손은 던짐이 아니다
  expect(releaseVelocity(true, 80, 80, null, 900)).toBe(0); // 정확히 80도 0
  expect(releaseVelocity(true, 79, 79, null, 900)).toBe(900);
  expect(releaseVelocity(true, 150, 400, 700, 300)).toBe(0); // 멈췄다 놓음
  expect(releaseVelocity(true, 100, 400, 700, 300)).toBe(0); // 정확히 100도 0
  expect(releaseVelocity(true, 99, 400, 700, 300)).toBe(700);
});

test('REQ-562 · releaseVelocity — 끊긴 손(fling false)은 표본 · 평균이 있어도 0 → 놓은 자리로 정착', () => {
  expect(releaseVelocity(false, 10, 50, 700, 900)).toBe(0);
  expect(switchTarget(0.7, releaseVelocity(false, 10, 50, -900, -900))).toBe(1);
  expect(switchTarget(0.3, releaseVelocity(false, 10, 50, 900, 900))).toBe(0);
});

test('REQ-564 · settleFor — 손으로 놓아 목표가 이미 열림과 같으면 null · 단추 · 위젯 · 로그아웃이 바꾸면 그쪽 · 놓았다 제자리로 돌아간 뒤의 단추 전환도 건다', () => {
  expect(settleFor(1, true)).toBeNull();
  expect(settleFor(0, false)).toBeNull();
  expect(settleFor(0, true)).toBe(1);
  expect(settleFor(1, false)).toBe(0);
  // 홈에서 끌다 제자리로 놓음(목표 0) → 액세서리가 연다 → 건다
  expect(settleFor(0, true)).toBe(1);
});

// ── 2. 열림 가게 ──
test('REQ-567 · studySwitch — 같은 값으로 set하면 알리지 않는다 · 바뀌면 한 번 알린다 · 듣기를 풀면 알리지 않는다', () => {
  const l = jest.fn();
  const off = studySwitch.subscribe(l);
  studySwitch.set(false);
  expect(l).toHaveBeenCalledTimes(0);
  studySwitch.set(true);
  expect(studySwitch.get()).toBe(true);
  expect(l).toHaveBeenCalledTimes(1);
  studySwitch.set(true);
  expect(l).toHaveBeenCalledTimes(1);
  off();
  studySwitch.set(false);
  expect(l).toHaveBeenCalledTimes(1);
  expect(studySwitch.get()).toBe(false);
});

// ── 3. 첫 사용 안내 ──
const fresh = () => parseHint(null);
test('REQ-569 · hintVisible — 첫날 보인다 · 같은 날 열 번 본 것도 하루 · 셋째 날까지 보이고 넷째 날은 안 보인다 · 셋째 날 안에선 그날 내내 보인다', () => {
  let s = fresh();
  expect(hintVisible(s, DAY)).toBe(true);
  for (let i = 0; i < 10; i++) s = hintSeen(s, DAY);
  expect(s.days).toEqual([DAY]);
  s = hintSeen(s, 2 * DAY);
  s = hintSeen(s, 3 * DAY);
  expect(hintVisible(s, 3 * DAY)).toBe(true); // 셋째 날 안
  s = hintSeen(s, 3 * DAY);
  expect(hintVisible(s, 3 * DAY)).toBe(true);
  expect(hintVisible(s, 4 * DAY)).toBe(false);
  expect(HINT_DAYS).toBe(3);
});

test('REQ-569 · hintLearned — 배우면 첫날에도 안 보인다 · hintSeen은 배운 뒤 날을 더하지 않는다 · 날 목록은 3을 넘지 않는다', () => {
  const l = hintLearned(fresh());
  expect(hintVisible(l, DAY)).toBe(false);
  expect(hintSeen(l, DAY).days).toEqual([]);
  let s = fresh();
  for (let d = 1; d <= 5; d++) s = hintSeen(s, d * DAY);
  expect(s.days).toHaveLength(3);
});

test('REQ-569 · parseHint — null · 깨진 글 · 꼴이 다른 값(숫자 아닌 날 · learned 없음)은 처음 상태', () => {
  const first = { days: [], learned: false };
  expect(parseHint(null)).toEqual(first);
  expect(parseHint('{깨짐')).toEqual(first);
  expect(parseHint(JSON.stringify({ days: ['x'], learned: false }))).toEqual(first);
  expect(parseHint(JSON.stringify({ days: [1] }))).toEqual(first);
  expect(parseHint('null')).toEqual(first);
  expect(parseHint(JSON.stringify({ days: [DAY], learned: true }))).toEqual({ days: [DAY], learned: true }); // 양성 — 바른 값은 그대로
});

test('REQ-569 · hintSeen — 바뀔 것이 없으면(같은 날 · 배운 뒤 · 3일 가득) 받은 객체 그대로 · 새 날이면 새 객체(받은 객체는 그대로)', () => {
  const one = hintSeen(fresh(), DAY);
  expect(hintSeen(one, DAY)).toBe(one);
  const learned = hintLearned(one);
  expect(hintSeen(learned, 2 * DAY)).toBe(learned);
  const full = hintSeen(hintSeen(one, 2 * DAY), 3 * DAY);
  expect(hintSeen(full, 4 * DAY)).toBe(full);
  const two = hintSeen(one, 2 * DAY);
  expect(two).not.toBe(one);
  expect(one.days).toEqual([DAY]);
});

test('REQ-569 · learnedBy — 닫힌 홈(0)에서 열림으로 놓으면 배웠다 · 정착 중 잡은 0.49도 · 정확히 0.5는 아니다 · 열린 공부(1)에서 잡은 손 · 닫힘으로 놓은 손은 아니다', () => {
  expect(learnedBy(0, 1)).toBe(true);
  expect(learnedBy(0.49, 1)).toBe(true);
  expect(learnedBy(0.5, 1)).toBe(false);
  expect(learnedBy(1, 1)).toBe(false);
  expect(learnedBy(0, 0)).toBe(false);
});

// ── 카드 바꾸기(카드 설계 2026-12-07 · 시안 가 renderVals) ──
// 수는 칸마다 toBeCloseTo — p ≤ 0.3의 홈 x는 −0(toBe · toEqual은 +0과 가른다) · 1 − 0.9 같은 부동소수
const CW = 390; // 시안 폭
const near = (c: Card, x: number, scale: number, shade: number) => {
  expect(c.x).toBeCloseTo(x, 2);
  expect(c.scale).toBeCloseTo(scale, 4);
  expect(c.shade).toBeCloseTo(shade, 4);
};
const rightEdge = (c: Card, w: number) => c.x + w / 2 + (c.scale * w) / 2; // 기준점 가운데

test('REQ-582 · ez — 0 → 0 · 0.25 → 0.125 · 0.5 → 0.5 · 1 → 1 · 범위 밖(−1 · 2)은 0 · 1로 자른다(시안 easeInOutQuad)', () => {
  expect(ez(0)).toBeCloseTo(0, 6);
  expect(ez(0.25)).toBeCloseTo(0.125, 6);
  expect(ez(0.5)).toBeCloseTo(0.5, 6);
  expect(ez(0.75)).toBeCloseTo(0.875, 6);
  expect(ez(1)).toBeCloseTo(1, 6);
  expect(ez(-1)).toBeCloseTo(0, 6);
  expect(ez(2)).toBeCloseTo(1, 6);
});

test('REQ-582 · homeCard — 진행 0이면 제자리(x 0 · 크기 1 · 그늘 0) · 1이면 x = −폭 × 150/390 · 그늘 1 · 크기는 0.999에서 0.88', () => {
  near(homeCard(0, CW, false), 0, 1, 0);
  near(homeCard(1, CW, false), -150, 1, 1); // A1 — 숨은 카드는 크기 1
  near(homeCard(0.999, CW, false), -150, 0.88, 1);
});

test('REQ-582 · 가라앉음 · 공부 그늘은 ez 곡선 — 홈 0.1: 크기 0.985 · 그늘 0.125 / 공부 0.25: x −292.5 · 크기 0.9475 · 그늘 0.875', () => {
  near(homeCard(0.1, CW, false), 0, 0.985, 0.125); // k = ez(0.1 / SINK_END) — SINK_END · 직선 k를 가른다
  near(studyCard(0.25, CW, false), -292.5, 0.9475, 0.875); // e = ez(0.25) = 0.125 — 직선 그늘 · 직선 크기를 가른다
});

test('REQ-582 · homeCard — 먼저 가라앉고 나중에 빠진다: 0 ~ 0.3에서 x 0 · 0.4에 크기 0.88 · 그늘 1 · 그때 |x| < 폭의 2%', () => {
  for (const p of [0, 0.1, 0.2, 0.3]) expect(homeCard(p, CW, false).x).toBeCloseTo(0, 6);
  expect(homeCard(0.2, CW, false).scale).toBeLessThan(1); // 0.3 전에도 가라앉는 중
  const at = homeCard(0.4, CW, false);
  expect(at.scale).toBeCloseTo(0.88, 6);
  expect(at.shade).toBeCloseTo(1, 6);
  expect(Math.abs(at.x)).toBeLessThan(CW * 0.02);
  expect(Math.abs(at.x)).toBeGreaterThan(0); // 0.3부터 이미 빠지는 중
});

test('REQ-582 · studyCard — 진행 0이면 x = −폭 · 크기 1(A1 숨음) · 그늘 1 · 0.001이면 크기 0.94이고 오른쪽 끝 ≤ 0(화면 밖) · 1이면 제자리', () => {
  const closed = studyCard(0, CW, false);
  near(closed, -CW, 1, 1);
  expect(rightEdge(closed, CW)).toBeLessThanOrEqual(0);
  const peek = studyCard(0.001, CW, false);
  expect(peek.scale).toBeCloseTo(0.94, 4);
  expect(rightEdge(peek, CW)).toBeLessThanOrEqual(0);
  near(studyCard(1, CW, false), 0, 1, 0);
});

test('REQ-582 · A1 숨은 카드는 크기 1 — 공부 p ≤ 0 · 홈 p ≥ 1(줄인 채 마운트되면 UIKit 자동 안쪽 여백이 줄어든 기하로 잰다)', () => {
  expect(studyCard(0, CW, false).scale).toBe(1);
  expect(studyCard(-0.2, CW, false).scale).toBe(1);
  expect(homeCard(1, CW, false).scale).toBe(1);
  expect(homeCard(1.2, CW, false).scale).toBe(1);
});

test('REQ-582 · 시안 값 그대로 — 폭 390 · 진행 0.5: 홈 x −24.49 · 크기 0.88 · 그늘 1 / 공부 x −195 · 크기 0.97 · 그늘 0.5', () => {
  near(homeCard(0.5, CW, false), -24.49, 0.88, 1);
  near(studyCard(0.5, CW, false), -195, 0.97, 0.5);
});

test('REQ-582 · 열린 구간 (0, 1)을 100칸으로 훑으면 홈 크기 · x는 줄기만 · 공부 x · 크기는 늘기만 · 홈 그늘은 늘기만 · 공부 그늘은 줄기만(되돌아 흔들림 0)', () => {
  const ps = Array.from({ length: 99 }, (_, i) => (i + 1) / 100);
  for (let i = 1; i < ps.length; i++) {
    const [h0, h1] = [homeCard(ps[i - 1], CW, false), homeCard(ps[i], CW, false)];
    const [s0, s1] = [studyCard(ps[i - 1], CW, false), studyCard(ps[i], CW, false)];
    expect(h1.scale).toBeLessThanOrEqual(h0.scale);
    expect(h1.x).toBeLessThanOrEqual(h0.x);
    expect(h1.shade).toBeGreaterThanOrEqual(h0.shade);
    expect(s1.x).toBeGreaterThan(s0.x);
    expect(s1.scale).toBeGreaterThanOrEqual(s0.scale);
    expect(s1.shade).toBeLessThanOrEqual(s0.shade);
  }
});

test('REQ-582 · 가로 거리는 폭에 비례하고 크기 · 그늘은 폭과 무관(390 → 1180에서 x만 1180/390배)', () => {
  for (const p of [0.2, 0.5, 0.75, 0.9]) {
    for (const f of [homeCard, studyCard]) {
      const [a, b] = [f(p, CW, false), f(p, 1180, false)];
      expect(b.x).toBeCloseTo((a.x * 1180) / CW, 6);
      expect(b.scale).toBeCloseTo(a.scale, 10);
      expect(b.shade).toBeCloseTo(a.shade, 10);
    }
  }
});

test('REQ-582 · cardTransform — [{ translateX }, { scale }] 순서(바뀌면 이동이 크기만큼 준다)', () => {
  expect(cardTransform({ x: -24, scale: 0.88, shade: 1 })).toEqual([{ translateX: -24 }, { scale: 0.88 }]);
});

test('REQ-584 · backdropOf — 진행 0 · 1은 0 · 0.05 · 0.95는 0.5 · 0.1 ~ 0.9는 1 · backdropOf(p) = backdropOf(1 − p)', () => {
  expect(backdropOf(0)).toBeCloseTo(0, 6);
  expect(backdropOf(1)).toBeCloseTo(0, 6);
  expect(backdropOf(0.05)).toBeCloseTo(0.5, 6);
  expect(backdropOf(0.95)).toBeCloseTo(0.5, 6);
  for (const p of [0.1, 0.3, 0.5, 0.7, 0.9]) expect(backdropOf(p)).toBeCloseTo(1, 6);
  for (const p of [0, 0.03, 0.07, 0.2, 0.5]) expect(backdropOf(p)).toBeCloseTo(backdropOf(1 - p), 6);
});

test('REQ-585 · 동작 줄이기면 두 카드 모두 어느 진행에서나 x 0 · 크기 1 · 그늘 0', () => {
  for (const p of [0, 0.001, 0.3, 0.5, 0.999, 1]) {
    near(homeCard(p, CW, true), 0, 1, 0);
    near(studyCard(p, CW, true), 0, 1, 0);
  }
});
