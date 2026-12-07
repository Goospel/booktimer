import { measureShortcut, repeatGate, shortcutHolders, TOGGLE_GAP_MS } from './measureShortcut';

// ⌥P 길 = 단축키 층(키 이벤트 전부 — useMeasureShortcut의 repeatGate()) → 그 화면 처리기의 시간 문(REQ-372 — useMeasureDashboard의 repeatGate(TOGGLE_GAP_MS)). busy는 빼고 본다
function viaShortcut(times: number[]): number[] {
  const key = repeatGate();
  const handler = repeatGate(TOGGLE_GAP_MS);
  return times.filter((t) => key(t) && handler(t));
}

/** 누르고 있기 — iPad 기본 키 반복(0.4초 뒤 0.1초마다 · 공개 자료. 이 기기 값은 U-99 ⑨) */
function held(from: number, until: number): number[] {
  const out = [from];
  for (let t = from + 400; t <= until; t += 100) out.push(t);
  return out;
}

/** gap 간격으로 n번 누름(0부터) */
function presses(gap: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => i * gap);
}

// 타이머 오프라인 T2 — 기기 쪽 시작 · 정지는 몇 ms라 busy가 두 번째 탭을 막지 못한다(빠른 두 번 누르기가 측정을 바로 끝내지 않게)
test('REQ-372 · 시작 · 정지 뒤 700ms 안의 두 번째 누름은 버리고, 버린 누름은 창을 늘리지 않는다', () => {
  expect(TOGGLE_GAP_MS).toBe(700);
  const gate = repeatGate(TOGGLE_GAP_MS);
  expect(gate(10_000)).toBe(true); // 시작
  expect(gate(10_699)).toBe(false); // 같은 손가락의 두 번째 탭 — 정지가 아니다
  expect(gate(11_398)).toBe(true); // 받은 10000에서 700ms 넘음 — 버린 10699가 창을 늘리지 않는다(탭엔 자동 반복이 없다 · 2026-12-07)
  expect(gate(12_097)).toBe(false); // 받은 11398에서 699ms
});

test('REQ-372 · 시계가 뒤로 가도 한 번 뒤엔 다시 받는다 — 받은 시각의 창에 갇히지 않는다', () => {
  const gate = repeatGate(TOGGLE_GAP_MS);
  const back = 10_000 - 3_600_000; // 기기 시계를 한 시간 뒤로
  expect(gate(10_000)).toBe(true);
  gate(back + 100); // 뒤로 간 직후 한 번은 버려도 된다
  expect(gate(back + 400)).toBe(true);
});

// Option+P = 그 화면 측정 버튼의 처리기(REQ-105).

test('REQ-105 · 버튼이 없는 화면에서는 단축키가 꺼져 있다', () => {
  const button = () => undefined;
  expect(measureShortcut({ button: null, busy: false, covered: false }).on).toBe(false);
  expect(measureShortcut({ button, busy: false, covered: true }).on).toBe(false);
  // 양성 대조 — 버튼이 있고 아무것도 덮지 않으면 켜진다
  expect(measureShortcut({ button, busy: false, covered: false }).on).toBe(true);
});

test('REQ-105 · 단축키는 그 화면 버튼의 처리기를 부르고 요청 중이면 무시된다', () => {
  const button = () => undefined;
  expect(measureShortcut({ button, busy: false, covered: false }).target).toBe(button);
  const busy = measureShortcut({ button, busy: true, covered: false });
  expect(busy.on).toBe(true);
  expect(busy.target).toBeNull();
});

test('REQ-105 · 두 탭 화면이 포커스를 주고받는 순서와 무관하게 마지막 보유자가 놓을 때만 단축키를 끈다', () => {
  for (const order of [[0, 1], [1, 0]]) {
    const calls: boolean[] = [];
    const hold = shortcutHolders((on) => calls.push(on));
    const releases = [hold(), hold()];
    expect(calls).toEqual([true]);
    releases[order[0]]();
    expect(calls).toEqual([true]);
    releases[order[0]](); // 두 번 놓아도 한 번
    expect(calls).toEqual([true]);
    releases[order[1]]();
    expect(calls).toEqual([true, false]);
  }
});

test('REQ-105 · 키를 누르고 있어 이어 오는 이벤트는 처음 한 번만 받는다', () => {
  const fresh = repeatGate();
  const got: boolean[] = [];
  let t = 0;
  for (; t <= 3000; t += 33) got.push(fresh(t));
  expect(got[0]).toBe(true);
  expect(got.slice(1).every((ok) => !ok)).toBe(true);
  expect(fresh(t - 33 + 1200)).toBe(true);
});

test('REQ-105 · 앞 키 이벤트와 0.25초 안은 누르고 있는 반복 — 버린 이벤트에서 이어 잰다 · 0.25초 쉬면 다시 누른 것', () => {
  const fresh = repeatGate();
  expect(fresh(0)).toBe(true);
  expect(fresh(200)).toBe(false);
  expect(fresh(400)).toBe(false); // 받은 0에서는 400이지만 버린 200에서 200
  expect(fresh(650)).toBe(true); // 버린 400에서 250
});

test('REQ-105 · 누르고 있기(0.4초 뒤 0.1초마다 3초)는 처리기까지 한 번 — 첫 반복은 처리기의 0.7초 문이 버리고, 떼고 0.5초 뒤 다시 누르면 받는다', () => {
  expect(viaShortcut([...held(0, 3000), 3500])).toEqual([0, 3500]);
});

test('REQ-105 · 0.3초 간격으로 계속 눌러도 끝없이 버리지 않는다 — 0.9초마다 받는다', () => {
  expect(viaShortcut(presses(300, 12))).toEqual([0, 900, 1800, 2700]);
});

test('REQ-105 · 시작 뒤 0.7초 안의 다시 누름은 화면 단추처럼 버리고, 그 뒤 첫 누름은 받는다', () => {
  expect(viaShortcut([0, 500, 800])).toEqual([0, 800]);
});
