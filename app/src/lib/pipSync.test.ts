// PiP 창 상태 · 누름 처리(설계 2026-12-20 §5.4 · T4). 네이티브는 가짜 — 판정과 원장 쓰기는 진짜(measureStore · startMeasure · stopMeasure).
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
let mockNative: null | Record<string, jest.Mock> = null;
jest.mock('../../modules/pip', () => ({
  get native() {
    return mockNative;
  },
}));

import type { Dashboard } from '../api/types';
import type { KV } from './draftSync';
import type { Ledger } from './measureLedger';
import { BUSY_ELSEWHERE } from './measureStart';
import { measureStore } from './measureSync';
import type { PipFrame } from './pip';
import { effectiveDashboard } from './visibleDashboard';

type PipSync = typeof import('./pipSync');
/** 모듈 상태(처음 한 번 configure · 누름 문 · 줄)를 시험마다 새로 */
const made: PipSync[] = [];
function fresh(): PipSync {
  let m!: PipSync;
  jest.isolateModules(() => {
    m = require('./pipSync');
  });
  made.push(m);
  return m;
}
function fakeNative(supported = true) {
  return {
    isSupported: jest.fn(() => supported),
    configure: jest.fn(async () => undefined),
    update: jest.fn(async () => undefined),
    reassertAudio: jest.fn(async () => undefined),
  };
}

const T = new Date(2026, 11, 21, 21, 30).getTime();
const iso = (t: number) => new Date(t).toISOString();
const noop = () => undefined;
const now0 = () => T;
const instant = async () => undefined;

function dash(p: { reading?: number; study?: number } = {}): Dashboard {
  return {
    todayGoalSeconds: 3600,
    todayReadSeconds: 600,
    hasActiveSession: p.reading !== undefined,
    activeStartedAt: p.reading !== undefined ? iso(p.reading) : null,
    activeBookTitle: p.reading !== undefined ? '데미안' : null,
    activeBook: p.reading !== undefined ? { id: 7, title: '데미안' } : null,
    readingBooks: [],
    wantToReadBooks: [],
    recentBookId: null,
    graph: {},
    study: {
      hasActiveSession: p.study !== undefined,
      activeStartedAt: p.study !== undefined ? iso(p.study) : null,
      todaySeconds: 0,
      activeBook: p.study !== undefined ? { id: 9, title: '선형대수학', author: null, coverUrl: null, isbn13: null, totalSeconds: 0 } : null,
      recentBookId: null,
      books: [],
    },
  } as unknown as Dashboard;
}
const readingFrame = (start = T - 60_000): PipFrame => ({
  mode: 'reading',
  bookId: 7,
  bookTitle: '데미안',
  title: '데미안',
  footer: '읽는 중',
  goalLabel: '',
  running: true,
  startMs: start,
  baseSeconds: 600,
  originMs: start,
  capMs: start + 6 * 3600_000,
  goalSeconds: 0,
});

function memoryKV(): KV & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => void map.set(k, v),
    removeItem: async (k) => void map.delete(k),
    getAllKeys: async () => [...map.keys()],
  };
}
/** 기준 값은 측정 없음(확인된 값) + 원장 */
async function openWith(ledger: Ledger, base: Dashboard = dash()) {
  const kv = memoryKV();
  kv.map.set('timer:1:state', JSON.stringify({ ledger, base: { d: base, at: T - 1000, sentAt: T - 1300, seq: 1 } }));
  await measureStore.open(kv, 1);
}
const readingLedger = (start: number): Ledger => ({ active: { mode: 'reading', startedAt: iso(start), bookId: 7, bookTitle: '데미안' }, done: [] });
/** 가게의 보이는 값으로 창을 다시 맞춘다 — 루트 surfaceSync 한 판과 같은 셈 */
function syncFromStore(m: PipSync, at: number) {
  const s = measureStore.get()!;
  m.syncPip(effectiveDashboard(s.base!, s.ledger, at, true).d, at, noop);
}
const deps = (load = jest.fn(async () => undefined), serverStop = jest.fn(async () => undefined)) => ({
  store: measureStore,
  load,
  serverStop: { reading: serverStop, study: serverStop },
});

beforeEach(() => {
  mockNative = fakeNative();
  jest.spyOn(console, 'log').mockImplementation(noop);
});
afterEach(async () => {
  made.splice(0).forEach((m) => m.clearPip()); // 다시 맞추기 타이머(자정까지)가 jest를 붙잡지 않게
  jest.useRealTimers();
  jest.restoreAllMocks();
  await measureStore.close();
});

test('PiP REQ-17 · 네이티브가 없거나 지원하지 않으면 아무것도 부르지 않고 던지지 않는다', () => {
  mockNative = null;
  const a = fresh();
  expect(() => {
    a.syncPip(dash({ reading: T - 60_000 }), T, noop);
    a.clearPip();
    a.reassertPipAudio();
  }).not.toThrow();
  const n = fakeNative(false);
  mockNative = n;
  const b = fresh();
  b.syncPip(dash({ reading: T - 60_000 }), T, noop);
  b.reassertPipAudio();
  expect([n.configure.mock.calls.length, n.update.mock.calls.length, n.reassertAudio.mock.calls.length]).toEqual([0, 0, 0]);
});

test('PiP REQ-11 · clearPip은 update(null)을 부르고 다시 맞추기 타이머 · 신호 기록을 지운다', async () => {
  jest.useFakeTimers({ now: T });
  const m = fresh();
  const resync = jest.fn();
  m.syncPip(dash({ reading: T - 60_000 }), T, resync);
  m.notePipState({ state: 'interrupt-began', at: T });
  m.clearPip();
  expect(mockNative!.update).toHaveBeenLastCalledWith(null);
  expect(m.lastPipFrame()).toBeNull();
  jest.advanceTimersByTime(48 * 3600_000);
  expect(resync).not.toHaveBeenCalled();
  // 신호 기록도 비었다 — 앞 계정의 끼어들기가 다음 계정의 누름을 버리지 않는다
  m.syncPip(dash({ reading: T - 60_000 }), T + 500, noop);
  expect(await m.handlePipToggle({ playing: false, at: T + 1000 }, { sync: async () => undefined, now: () => T + 1000, wait: instant, run: async () => ({}) })).toBe('stop ok');
});

test('PiP REQ-01 · syncPip은 처음 한 번만 configure(네이티브 설정만)하고 흐르는 창 값을 update에 넘기며 타이머를 건다', () => {
  jest.useFakeTimers({ now: T });
  const m = fresh();
  const resync = jest.fn();
  const start = T - 60_000;
  m.syncPip(dash({ reading: start }), T, resync);
  m.syncPip(dash({ reading: start }), T, resync);
  expect(mockNative!.configure.mock.calls).toEqual([[{ back: true, size: 40, alpha: 1, mix: true, silent: false, linear: true, live: false, tb: true, prohibit: false }]]);
  const midnight = new Date(2026, 11, 22).getTime();
  expect(mockNative!.update).toHaveBeenLastCalledWith({
    mode: 'reading',
    title: '데미안',
    footer: '읽는 중',
    goalLabel: '목표 1시간',
    running: true,
    startMs: start,
    baseSeconds: 600,
    originMs: start,
    capMs: midnight,
    goalSeconds: 3600,
  }); // bookId · bookTitle은 네이티브에 보내지 않는다
  const goalAt = start + (3600 - 600) * 1000; // 목표를 채우는 순간 「채움」으로 다시 맞춘다
  jest.advanceTimersByTime(goalAt - T - 1);
  expect(resync).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(resync).toHaveBeenCalledTimes(1); // 두 번 맞췄어도 타이머는 하나
});

test('PiP REQ-01 · 앱을 나가는 순간(resign) 흐르는 창을 한 번 다시 그린다 — 앞에 있는 동안 안 그린 옛 시간이 창에 먼저 보이지 않게', () => {
  mockNative = fakeNative();
  const m = fresh();
  m.syncPip(dash({ reading: T - 60_000 }), T, noop);
  mockNative.update.mockClear();
  m.notePipState({ state: 'active', at: T + 1000 });
  expect(mockNative.update).not.toHaveBeenCalled();
  m.notePipState({ state: 'resign', at: T + 300_000 });
  expect(mockNative.update).toHaveBeenCalledTimes(1);
  expect(mockNative.update).toHaveBeenCalledWith(expect.objectContaining({ running: true, originMs: T - 60_000 }));
});

test('PiP REQ-01 · 재는 중이 아니면 나가도 창을 다시 그리지 않는다', () => {
  mockNative = fakeNative();
  const m = fresh();
  m.syncPip(dash(), T, noop);
  mockNative.update.mockClear();
  m.notePipState({ state: 'resign', at: T + 1000 });
  expect(mockNative.update).not.toHaveBeenCalled();
});

test('PiP REQ-09 · reassertPipAudio는 흐르는 창일 때만 네이티브를 부른다', () => {
  const m = fresh();
  m.reassertPipAudio();
  m.syncPip(dash({ reading: T - 60_000 }), T, noop);
  m.syncPip(dash(), T, noop); // 멈춘 창
  m.reassertPipAudio();
  expect(mockNative!.reassertAudio).not.toHaveBeenCalled();
  m.syncPip(dash({ reading: T }), T, noop);
  m.reassertPipAudio();
  expect(mockNative!.reassertAudio).toHaveBeenCalledTimes(1);
});

test('PiP REQ-05 · ‖ 처리는 그 모드 기기 측정을 누른 시각으로 끝낸다(처리 시각이 아니라)', async () => {
  const m = fresh();
  const start = T - 60_000;
  await openWith(readingLedger(start));
  jest.spyOn(Date, 'now').mockReturnValue(T + 9000); // 처리는 늦게
  expect(await m.runPipToggle('stop', readingFrame(start), T, deps())).toEqual({});
  expect(measureStore.get()!.ledger.done).toEqual([expect.objectContaining({ mode: 'reading', startedAt: iso(start), endedAt: iso(T) })]);
  expect(measureStore.get()!.ledger.active).toBeNull();
});

test('PiP REQ-05 · ▶ 처리는 앞 창의 모드 · 책으로 누른 시각에 시작한다', async () => {
  const m = fresh();
  await openWith({ active: null, done: [] });
  const study: PipFrame = { ...readingFrame(), mode: 'study', bookId: 9, bookTitle: '선형대수학', running: false };
  jest.spyOn(Date, 'now').mockReturnValue(T + 9000);
  expect(await m.runPipToggle('start', study, T, deps())).toEqual({});
  expect(measureStore.get()!.ledger.active).toEqual({ mode: 'study', startedAt: iso(T), bookId: 9, bookTitle: '선형대수학' });
});

test('PiP REQ-05 · 다른 모드가 재는 중이면 ▶는 BUSY_ELSEWHERE를 돌려주고 원장을 바꾸지 않는다', async () => {
  const m = fresh();
  const ledger = readingLedger(T - 60_000);
  await openWith(ledger);
  const study: PipFrame = { ...readingFrame(), mode: 'study', bookId: 9, bookTitle: '선형대수학', running: false };
  expect(await m.runPipToggle('start', study, T, deps())).toEqual({ error: BUSY_ELSEWHERE });
  expect(measureStore.get()!.ledger).toEqual(ledger);
});

test('PiP REQ-05 · 웹 시작 측정의 ‖는 그 모드의 serverStop을 부른다', async () => {
  const m = fresh();
  await openWith({ active: null, done: [] }, dash({ reading: T - 60_000 })); // 서버에 열린(웹 시작) 독서 — 원장은 비어 있다
  const readingStop = jest.fn(async () => undefined);
  const studyStop = jest.fn(async () => undefined);
  await m.runPipToggle('stop', readingFrame(), T, { store: measureStore, load: jest.fn(async () => undefined), serverStop: { reading: readingStop, study: studyStop } });
  expect([readingStop.mock.calls.length, studyStop.mock.calls.length]).toEqual([1, 0]);
});

test('PiP REQ-12 · ‖ 바로 뒤(0.3초 안) will-stop이 오면 원장을 바꾸지 않고 「stop drop will-stop」', async () => {
  const m = fresh();
  const start = T - 60_000;
  const ledger = readingLedger(start);
  await openWith(ledger);
  syncFromStore(m, T);
  const sync = jest.fn(async () => undefined);
  const wait = jest.fn(async () => m.notePipState({ state: 'will-stop', at: T + 1 })); // ✕ — 누름 1ms 뒤 창이 닫힌다(2026-12-22 실측)
  const r = await m.handlePipToggle({ playing: false, at: T }, { sync, now: now0, wait, run: (a, f, at) => m.runPipToggle(a, f, at, deps()) });
  expect(r).toBe('stop drop will-stop');
  expect(measureStore.get()!.ledger).toEqual(ledger);
});

test('PiP REQ-12 · 미룸 창이 지나도록 취소 신호가 없으면 누른 시각으로 정지하고 「stop ok」', async () => {
  const m = fresh();
  const start = T - 60_000;
  await openWith(readingLedger(start));
  syncFromStore(m, T);
  m.notePipState({ state: 'will-stop', at: T - 1500 }); // 창 밖(앞 1초보다 이르다)
  const wait = jest.fn(instant);
  jest.spyOn(Date, 'now').mockReturnValue(T + 1600);
  const r = await m.handlePipToggle({ playing: false, at: T }, { sync: async () => undefined, now: now0, wait, run: (a, f, at) => m.runPipToggle(a, f, at, deps()) });
  expect(r).toBe('stop ok');
  expect(wait).toHaveBeenCalledWith(1500);
  expect(measureStore.get()!.ledger.done).toEqual([expect.objectContaining({ endedAt: iso(T) })]);
});

test('PiP REQ-13 · 700ms 안 두 번째 누름(‖ 뒤 ▶)은 그리지도 않고 원장을 한 번만 바꾸며 「skip」', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000));
  syncFromStore(m, T);
  const run = jest.fn((a: 'start' | 'stop', f: PipFrame, at: number) => m.runPipToggle(a, f, at, deps()));
  const sync = async () => undefined;
  const opts = { sync, now: () => T + 300, wait: instant, run };
  const before = sent().length;
  const first = m.handlePipToggle({ playing: false, at: T }, opts);
  const second = m.handlePipToggle({ playing: true, at: T + 300 }, opts); // 누른 그림이 「멈춤」이라 ▶ — 뜻은 맞지만 문이 거른다
  expect([await first, await second]).toEqual(['stop ok', 'skip']);
  expect(sent().slice(before).map((f) => f!.running)).not.toContain(true); // ▶ 그림은 안 나간다
  expect(run).toHaveBeenCalledTimes(1);
  expect(measureStore.get()!.ledger.done).toHaveLength(1);
});

test('PiP REQ-13 · 미룸 중에 700ms 넘어 온 같은 뜻의 두 번째 누름은 앞 처리가 끝난 창으로 판정해 「skip」 — 원장은 한 번만 바뀐다', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000));
  syncFromStore(m, T);
  let release!: () => void;
  const held = new Promise<void>((ok) => (release = ok));
  const wait = jest.fn(() => held); // 첫 누름이 미룸 중이다
  const run = jest.fn((a: 'start' | 'stop', f: PipFrame, at: number) => m.runPipToggle(a, f, at, deps()));
  const sync = async () => syncFromStore(m, T + 2000);
  const opts = { sync, now: () => T + 900, wait, run };
  const first = m.handlePipToggle({ playing: false, at: T }, opts);
  const second = m.handlePipToggle({ playing: false, at: T + 900 }, opts);
  release();
  expect([await first, await second]).toEqual(['stop ok', 'skip']);
  expect(run).toHaveBeenCalledTimes(1);
  expect(measureStore.get()!.ledger.done).toHaveLength(1);
});

test('PiP REQ-05 · 받든 버리든 끝에 sync를 한 번 부른다', async () => {
  const m = fresh();
  const run = jest.fn(async () => ({}));
  const sync = jest.fn(async () => undefined);
  // 창 없음 → skip
  expect(await m.handlePipToggle({ playing: true, at: T }, { sync, now: now0, wait: instant, run })).toBe('skip');
  expect(sync).toHaveBeenCalledTimes(1);
  m.syncPip(dash({ reading: T - 60_000 }), T, noop);
  // 버림
  m.notePipState({ state: 'stopped', at: T + 10_000 });
  expect(await m.handlePipToggle({ playing: false, at: T + 10_000 }, { sync, now: () => T + 10_000, wait: instant, run })).toBe('stop drop stopped');
  expect(sync).toHaveBeenCalledTimes(2);
  // 받음 · 실행 오류
  run.mockResolvedValueOnce({ error: '측정을 끝내지 못했어요' } as never);
  expect(await m.handlePipToggle({ playing: false, at: T + 20_000 }, { sync, now: () => T + 20_000, wait: instant, run })).toBe('stop error 측정을 끝내지 못했어요');
  expect(sync).toHaveBeenCalledTimes(3);
});

// ── PR 1524 리뷰 후속 ──
test('PiP REQ-12 · 멈춘 창의 ▶도 미룸 창 안 시스템 신호(suspended-on)면 버리고 측정을 열지 않는다', async () => {
  const m = fresh();
  await openWith({ active: null, done: [] });
  m.syncPip(dash({ reading: T - 60_000 }), T - 1000, noop); // 흐르던 창
  syncFromStore(m, T); // 측정이 끝나 멈춘 창
  expect(m.lastPipFrame()!.running).toBe(false);
  const wait = jest.fn(async () => m.notePipState({ state: 'suspended-on', at: T + 300 })); // 잠금 해제 · FaceTime 끝에 시스템이 부른 재생
  const r = await m.handlePipToggle({ playing: true, at: T }, { sync: async () => undefined, now: now0, wait, run: (a, f, at) => m.runPipToggle(a, f, at, deps()) });
  expect(r).toBe('start drop suspended-on');
  expect(measureStore.get()!.ledger.active).toBeNull();
});

test('PiP REQ-13 · 처리기에 10초 넘게 늦게 온 누름은 「skip」 — 측정을 건드리지 않고 sync만 한 번', async () => {
  const m = fresh();
  m.syncPip(dash({ reading: T - 60_000 }), T, noop);
  const run = jest.fn(async () => ({}));
  const sync = jest.fn(async () => undefined);
  expect(await m.handlePipToggle({ playing: false, at: T }, { sync, now: () => T + 10_001, wait: instant, run })).toBe('skip');
  expect(run).toHaveBeenCalledTimes(0);
  expect(sync).toHaveBeenCalledTimes(1);
});

test('PiP REQ-13 · 줄에서 10초 넘게 기다린 누름은 버리지 않는다 — 늦게 「도착한」 누름만 버린다', async () => {
  const m = fresh();
  m.syncPip(dash({ reading: T - 60_000 }), T, noop);
  let t = T;
  const wait = jest.fn(async (ms: number) => void (ms > 100 && (t += 12_000))); // 앞 ‖의 판정 · 서버 정지가 오래 걸렸다
  const run = jest.fn(async () => ({}));
  const o = { sync: async () => m.syncPip(dash(), t, noop), now: () => t, wait, run };
  const first = m.handlePipToggle({ playing: false, at: T }, o);
  const second = m.handlePipToggle({ playing: true, at: T + 800 }, o);
  expect([await first, await second]).toEqual(['stop ok', 'start ok']);
});

test('PiP REQ-12 · 3시간 전 끼어들기(끝 신호 없음) 뒤 foreground · started가 왔으면 ‖는 받아 누른 시각으로 정지한다', async () => {
  const m = fresh();
  const start = T - 4 * 3600_000;
  await openWith(readingLedger(start));
  syncFromStore(m, T);
  m.notePipState({ state: 'interrupt-began', at: T - 3 * 3600_000 });
  m.notePipState({ state: 'foreground', at: T - 2 * 3600_000 });
  m.notePipState({ state: 'started', at: T - 60_000 });
  const r = await m.handlePipToggle({ playing: false, at: T }, { sync: async () => undefined, now: now0, wait: instant, run: (a, f, at) => m.runPipToggle(a, f, at, deps()) });
  expect(r).toBe('stop ok');
  expect(measureStore.get()!.ledger.done).toEqual([expect.objectContaining({ endedAt: iso(T) })]);
});

test('PiP REQ-05 · 공부 웹 측정의 ‖는 공부 serverStop만 부른다', async () => {
  const m = fresh();
  await openWith({ active: null, done: [] }, dash({ study: T - 60_000 }));
  const readingStop = jest.fn(async () => undefined);
  const studyStop = jest.fn(async () => undefined);
  const f: PipFrame = { ...readingFrame(), mode: 'study', bookId: 9, bookTitle: '선형대수학' };
  await m.runPipToggle('stop', f, T, { store: measureStore, load: jest.fn(async () => undefined), serverStop: { reading: readingStop, study: studyStop } });
  expect([readingStop.mock.calls.length, studyStop.mock.calls.length]).toEqual([0, 1]);
});

test('PiP REQ-05 · 공부가 재는 중이면(웹 시작) 독서 창 ▶도 BUSY_ELSEWHERE · 원장 그대로', async () => {
  const m = fresh();
  await openWith({ active: null, done: [] }, dash({ study: T - 60_000 }));
  const f: PipFrame = { ...readingFrame(), running: false };
  expect(await m.runPipToggle('start', f, T, deps())).toEqual({ error: BUSY_ELSEWHERE });
  expect(measureStore.get()!.ledger).toEqual({ active: null, done: [] });
});

test('PiP REQ-17 · 창 값에 유한하지 않은 숫자가 있으면 네이티브에 넘기지 않고 창을 닫는다(Swift Int 변환 크래시 방지)', () => {
  const m = fresh();
  const bad = { ...dash({ reading: T - 60_000 }), todayReadSeconds: Number.NaN } as Dashboard;
  m.syncPip(bad, T, noop);
  expect(mockNative!.update).toHaveBeenLastCalledWith(null);
  m.syncPip(dash({ reading: T - 60_000 }), T, noop); // 양성 대조 — 정상 값은 넘긴다
  expect(mockNative!.update).toHaveBeenLastCalledWith(expect.objectContaining({ baseSeconds: 600, running: true }));
});

// ── 단추 즉시 반응(설계 2026-12-22) ──
/** 풀어 줄 때까지 기다리는 wait — 그림 미룸(짧은 것)은 곧바로 지나가고 판정 미룸(1.5초)만 붙잡는다 */
function gated() {
  const free: (() => void)[] = [];
  const wait = jest.fn((ms: number) => (ms <= 100 ? Promise.resolve() : new Promise<void>((ok) => void free.push(ok))));
  return { wait, release: () => free.splice(0).forEach((f) => f()) };
}
const tick = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
type Sent = { footer: string; running: boolean; startMs: number; baseSeconds: number; originMs: number; capMs: number } | null;
const sent = (): Sent[] => mockNative!.update.mock.calls.map((c) => c[0] as Sent);
const lastSent = () => sent().at(-1)!;
/** 네이티브가 t에 보일 큰 시계(이번 측정) · 오늘 합계 — Swift PipValues.clock · seconds와 같은 셈 */
const clock = (f: NonNullable<Sent>, t: number) => Math.max(0, Math.floor((Math.min(t, f.capMs) - f.startMs) / 1000));
const today = (f: NonNullable<Sent>, t: number) => f.baseSeconds + Math.max(0, Math.floor((Math.min(t, f.capMs) - f.originMs) / 1000));

test('PiP REQ-20 · ‖를 누르면 판정(1.5초)을 기다리지 않고 멈춘 그림을 보낸다 — 참값(last)과 원장은 판정 뒤에 바뀐다', async () => {
  const m = fresh();
  const start = T - 60_000;
  await openWith(readingLedger(start));
  syncFromStore(m, T - 500);
  const { wait, release } = gated();
  const job = m.handlePipToggle({ playing: false, at: T }, { sync: async () => syncFromStore(m, T + 1600), now: now0, wait, run: (a, f, at) => m.runPipToggle(a, f, at, deps()) });
  await tick();
  expect(lastSent()).toEqual(expect.objectContaining({ footer: '멈춤', running: false, baseSeconds: 600 + 60, originMs: T, capMs: T }));
  expect([m.lastPipFrame()!.running, measureStore.get()!.ledger.done.length]).toEqual([true, 0]);
  release();
  expect(await job).toBe('stop ok');
  expect([m.lastPipFrame()!.running, measureStore.get()!.ledger.done.length]).toEqual([false, 1]);
  expect([lastSent()!.running, clock(lastSent()!, T + 1600), today(lastSent()!, T + 1600)]).toEqual([false, 60, 660]); // 확정 판도 같은 시계
});

test('PiP REQ-21 · 판정을 기다리는 동안 다른 판(syncPip)이 와도 누른 그림을 덮지 않는다', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000));
  syncFromStore(m, T - 500);
  const { wait, release } = gated();
  const job = m.handlePipToggle({ playing: false, at: T }, { sync: async () => syncFromStore(m, T + 1600), now: now0, wait, run: async () => ({}) });
  await tick();
  syncFromStore(m, T + 700); // 1초 갔을 참값 판이 끼어든다
  expect([lastSent()!.running, clock(lastSent()!, T + 700), today(lastSent()!, T + 700)]).toEqual([false, 60, 660]);
  release();
  await job;
});

test.each([
  ['받아들여졌으면 멈춘 창', {}, false],
  ['실패했으면 흐르는 창', { error: '측정을 끝내지 못했어요' }, true],
])('PiP REQ-21 · ‖ 처리가 끝나면 맞추기(sync)를 기다리지 않고 참값을 보낸다(%s) — 그 뒤 새 측정은 흐른다', async (_, result, running) => {
  const m = fresh();
  m.syncPip(dash({ reading: T - 60_000 }), T - 500, noop);
  let synced!: () => void;
  const sync = jest.fn(() => new Promise<void>((ok) => (synced = ok))); // 앞 판(Live Activity · 위젯)이 밀려 있다
  const job = m.handlePipToggle({ playing: false, at: T }, { sync, now: now0, wait: instant, run: async () => result });
  await tick();
  expect([sync.mock.calls.length, lastSent()!.running]).toEqual([1, running]);
  m.syncPip(dash({ reading: T + 5000 }), T + 6000, noop); // 앱에서 새로 시작한 측정 — 누른 그림이 남아 있으면 이것도 「멈춤」으로 덮인다
  expect(lastSent()).toEqual(expect.objectContaining({ running: true, originMs: T + 5000 }));
  synced();
  await job;
});

test('PiP REQ-20 · ▶가 받아들여지면 맞추기(sync)가 밀려도 창이 흐르고, 그때 누른 ‖도 버리지 않는다', async () => {
  const m = fresh();
  m.syncPip(dash({ reading: T - 60_000 }), T - 2000, noop);
  m.syncPip(dash(), T - 1000, noop); // 멈춘 창
  const o = (t: number) => ({ sync: async () => undefined, now: () => t, wait: instant, run: async () => ({}) }); // sync가 새 판을 못 보낸 채 끝난다
  expect(await m.handlePipToggle({ playing: true, at: T }, o(T))).toBe('start ok');
  expect(lastSent()).toEqual(expect.objectContaining({ running: true, originMs: T }));
  expect(await m.handlePipToggle({ playing: false, at: T + 2000 }, o(T + 2000))).toBe('stop ok');
});

test('PiP REQ-22 · 알람 · 시리가 먼저 온 뒤(끼어들기 중)의 누름은 멈춘 그림을 보내지 않고 참값을 한 번 보낸다', async () => {
  const m = fresh();
  m.syncPip(dash({ reading: T - 60_000 }), T - 500, noop);
  m.notePipState({ state: 'interrupt-began', at: T - 10 });
  const before = sent().length;
  expect(await m.handlePipToggle({ playing: false, at: T }, { sync: async () => undefined, now: now0, wait: instant, run: async () => ({}) })).toBe('stop drop interrupted');
  expect(sent().slice(before).map((f) => f!.running)).toEqual([true]);
});

test('PiP REQ-22 · 기다리는 동안 시스템 정지 신호(알람 · 시리)가 오면 그 순간 참값(흐르는 창)을 다시 보낸다 — 판정 끝을 기다리지 않는다', async () => {
  const m = fresh();
  const start = T - 60_000;
  const ledger = readingLedger(start);
  await openWith(ledger);
  syncFromStore(m, T - 500);
  const { wait, release } = gated();
  const job = m.handlePipToggle({ playing: false, at: T }, { sync: async () => syncFromStore(m, T + 1600), now: now0, wait, run: (a, f, at) => m.runPipToggle(a, f, at, deps()) });
  await tick();
  expect(lastSent()!.running).toBe(false); // 양성 대조 — 그 전까지는 누른 그림
  m.notePipState({ state: 'interrupt-began', at: T + 200 });
  expect(lastSent()).toEqual(expect.objectContaining({ footer: '읽는 중', running: true, originMs: start }));
  release();
  expect(await job).toBe('stop drop interrupt-began');
  expect(measureStore.get()!.ledger).toEqual(ledger);
});

test('PiP REQ-22 · ✕(누름 1ms 뒤 will-stop)면 신호가 JS에 20ms 늦게 닿아도 멈춘 그림을 한 번도 보내지 않는다', async () => {
  jest.useFakeTimers({ now: T });
  const m = fresh();
  m.syncPip(dash({ reading: T - 60_000 }), T - 500, noop);
  const before = sent().length;
  const job = m.handlePipToggle({ playing: false, at: T }, { sync: async () => undefined, run: async () => ({}) }); // 기다림은 진짜 타이머 — PIP_PAINT_MS가 짧으면 여기서 샌다
  await jest.advanceTimersByTimeAsync(20);
  m.notePipState({ state: 'will-stop', at: T + 1 });
  await jest.advanceTimersByTimeAsync(20_000); // 판정이 끝날 때까지 — deferMs를 늘려도 넉넉히
  expect(await job).toBe('stop drop will-stop');
  expect(sent().slice(before).map((f) => f!.running)).not.toContain(false);
});

test('PiP REQ-22 · 버린 누름(10초 넘게 늦음)은 그리지 않고 보이던 창을 그대로 한 번 보낸다 — 네이티브가 세운 초침이 다시 간다', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000));
  syncFromStore(m, T - 500);
  const { wait, release } = gated();
  const before = sent().length;
  const late = m.handlePipToggle({ playing: false, at: T - 10_001 }, { sync: async () => undefined, now: now0, wait, run: async () => ({}) });
  await tick();
  expect(sent().slice(before).map((f) => f!.running)).toEqual([true]);
  expect(await late).toBe('skip');
  release();
});

test('PiP REQ-20 · ‖ 뒤 0.7초 넘어 ▶면 곧바로 흐르는 그림 — 앞 ‖ 처리가 끝나도 덮지 않고, 원장은 ‖ 시각 정지 · ▶ 시각 시작', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000), { ...dash(), readingBooks: [{ id: 7, title: '데미안' }] } as unknown as Dashboard); // 서재에 있는 책이어야 ▶가 같은 책으로 연다
  syncFromStore(m, T - 500);
  const free: (() => void)[] = [];
  const wait = jest.fn((ms: number) => (ms <= 100 ? Promise.resolve() : new Promise<void>((ok) => void free.push(ok))));
  const at2 = T + 800;
  let clockNow = T;
  const o = { sync: async () => syncFromStore(m, clockNow), now: () => clockNow, wait, run: (a: 'start' | 'stop', f: PipFrame, at: number) => m.runPipToggle(a, f, at, deps()) };
  const first = m.handlePipToggle({ playing: false, at: T }, o);
  await tick();
  clockNow = at2;
  const second = m.handlePipToggle({ playing: true, at: at2 }, o);
  await tick();
  expect(lastSent()).toEqual(expect.objectContaining({ footer: '읽는 중', running: true, baseSeconds: 660, originMs: at2 }));
  clockNow = T + 1500;
  const from = sent().length;
  free.splice(0).forEach((f) => f()); // 앞 ‖의 판정이 끝난다
  expect(await first).toBe('stop ok');
  await tick();
  expect(sent().slice(from).every((f) => f!.running)).toBe(true); // 멈춘 그림이 번쩍이지 않는다
  clockNow = at2 + 1500;
  free.splice(0).forEach((f) => f());
  expect(await second).toBe('start ok');
  expect(measureStore.get()!.ledger.done).toEqual([expect.objectContaining({ endedAt: iso(T) })]);
  expect(measureStore.get()!.ledger.active).toEqual(expect.objectContaining({ mode: 'reading', startedAt: iso(at2), bookId: 7 }));
  expect([lastSent()!.running, clock(lastSent()!, at2 + 1500), today(lastSent()!, at2 + 1500)]).toEqual([true, 1, 661]);
});

test('PiP REQ-30 · 독서 ‖의 확정 판은 큰 시계가 누른 시각의 이번 시간이다 — 미룸 동안 끼어든 판이 먼저 굳혀도 튀지 않고 오늘 합계도 그대로', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000));
  syncFromStore(m, T - 500);
  const { wait, release } = gated();
  const job = m.handlePipToggle({ playing: false, at: T }, { sync: async () => syncFromStore(m, T + 5000), now: now0, wait, run: async (a, f, at) => {
    const r = await m.runPipToggle(a, f, at, deps());
    syncFromStore(m, T + 3000); // 측정이 끝난 값으로 먼저 온 판
    return r;
  } });
  await tick();
  release();
  expect(await job).toBe('stop ok');
  expect([lastSent()!.running, clock(lastSent()!, T + 9000), today(lastSent()!, T + 9000)]).toEqual([false, 60, 660]);
});

test('PiP REQ-21 · 공부 ‖의 확정 판은 누른 시각의 시간이다 — 미룸 동안 끼어든 판이 먼저 굳혀도 튀지 않는다', async () => {
  const m = fresh();
  const start = T - 90_000;
  await openWith({ active: { mode: 'study', startedAt: iso(start), bookId: 9, bookTitle: '선형대수학' }, done: [] });
  syncFromStore(m, T - 500);
  const { wait, release } = gated();
  const run = async (a: 'start' | 'stop', f: PipFrame, at: number) => {
    const r = await m.runPipToggle(a, f, at, deps());
    syncFromStore(m, T + 2500); // 원장이 바뀌면 루트가 한 판 맞춘다 — 처리 함수가 돌아오기 전에
    return r;
  };
  const job = m.handlePipToggle({ playing: false, at: T }, { sync: async () => syncFromStore(m, T + 2600), now: now0, wait, run });
  await tick();
  const from = sent().length;
  release();
  expect(await job).toBe('stop ok');
  expect(sent().slice(from - 1).map((f) => [f!.running, clock(f!, T + 9000)])).toEqual(sent().slice(from - 1).map(() => [false, 90]));
  expect(lastSent()!.footer).toBe('멈춤');
});

test('PiP REQ-23 · ‖ 뒤 0.1초 넘어 창이 닫혀도(✕ · 확대 · 앱 아이콘) 누른 시각으로 정지한다', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000));
  syncFromStore(m, T - 500);
  const { wait, release } = gated();
  const job = m.handlePipToggle({ playing: false, at: T }, { sync: async () => syncFromStore(m, T + 1600), now: now0, wait, run: (a, f, at) => m.runPipToggle(a, f, at, deps()) });
  await tick();
  m.notePipState({ state: 'will-stop', at: T + 500 });
  m.notePipState({ state: 'stopped', at: T + 1300 });
  expect(lastSent()!.running).toBe(false); // 그림도 되돌리지 않는다
  release();
  expect(await job).toBe('stop ok');
  expect(measureStore.get()!.ledger.done).toEqual([expect.objectContaining({ endedAt: iso(T) })]);
});

test('PiP REQ-11 · 판정 중에 로그아웃(clearPip)하면 그 누름이 창을 되살리지 않는다', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000));
  syncFromStore(m, T - 500);
  const { wait, release } = gated();
  const job = m.handlePipToggle({ playing: false, at: T }, { sync: async () => undefined, now: now0, wait, run: async () => ({}) });
  await tick();
  m.clearPip();
  expect(lastSent()).toBeNull(); // 기다리던 누른 그림도 함께 버린다 — 남으면 로그아웃 뒤에도 창이 떠 있다
  const before = sent().length;
  release();
  await job;
  expect([sent().slice(before).filter(Boolean), m.lastPipFrame()]).toEqual([[], null]);
});

// ── 전화(설계 2026-12-22 전화 · 확대 · 그림 §3) — 사용자가 전화를 시험할 수 없다. 신호가 어떤 차례로 와도 결과가 같다는 것을 여기서 잰다 ──
type Step = '벨' | '멈춤' | '재생' | '끼어들기' | '끼어들기 끝' | '닫힘' | '통화 끝';
/** t0에 창이 떠 있고 독서를 재는 중인 앱에 네이티브 사건을 [t0 + ms, 사건] 차례로 흘린다 — 가짜 시계 · 진짜 판정 · 진짜 원장 */
async function play(steps: [number, Step][], { window = true, m = fresh(), t0 = T } = {}) {
  jest.useFakeTimers({ now: t0 - 1000 });
  await openWith(readingLedger(t0 - 60_000));
  syncFromStore(m, t0 - 1000);
  if (window) m.notePipState({ state: 'will-start', at: t0 - 50_000 });
  const before = sent().length;
  const o = { sync: async () => syncFromStore(m, Date.now()), run: (a: 'start' | 'stop', f: PipFrame, at: number) => m.runPipToggle(a, f, at, deps()) };
  const logs: string[] = [];
  const toggle = (e: Parameters<PipSync['handlePipToggle']>[0]) => void m.handlePipToggle(e, o).then((r) => logs.push(r));
  const fire: Record<Step, (at: number) => void> = {
    벨: (at) => (m.notePipState({ state: 'call-began', at }), toggle({ playing: false, at, call: true })),
    멈춤: (at) => (m.notePipState({ state: 'set-playing-off', at }), toggle({ playing: false, at })),
    재생: (at) => (m.notePipState({ state: 'set-playing-on', at }), toggle({ playing: true, at })),
    끼어들기: (at) => m.notePipState({ state: 'interrupt-began', at }),
    '끼어들기 끝': (at) => m.notePipState({ state: 'interrupt-ended', at }),
    닫힘: (at) => (m.notePipState({ state: 'will-stop', at }), void setTimeout(() => m.notePipState({ state: 'stopped', at: at + 800 }), 800)),
    '통화 끝': (at) => m.notePipState({ state: 'call-ended', at }),
  };
  for (const [ms, what] of steps) {
    await jest.advanceTimersByTimeAsync(t0 + ms - Date.now());
    fire[what](Date.now());
  }
  await jest.advanceTimersByTimeAsync(5000);
  const { ledger } = measureStore.get()!;
  const since = (t: string | null | undefined) => (t ? Date.parse(t) - t0 : null);
  /** 보낸 그림의 흐름 — 흐름 · 멈춤이 바뀔 때마다 한 칸 */
  const shown = sent().slice(before).map((f) => f!.running).filter((on, i, all) => on !== all[i - 1]);
  const out = { stops: ledger.done.map((d) => since(d.endedAt)), start: ledger.active && since(ledger.active.startedAt), shown, logs };
  m.clearPip();
  await measureStore.close();
  jest.useRealTimers();
  return out;
}
const orders = (rest: Step[]): Step[][] => (rest.length === 0 ? [[]] : rest.flatMap((x, i) => orders(rest.filter((_, j) => j !== i)).map((o) => [x, ...o])));
const subsets = (xs: Step[]): Step[][] => xs.reduce<Step[][]>((all, x) => [...all, ...all.map((s) => [...s, x])], [[]]);

test.each([[1, 53], [450, 53], [2000, 15]])('PiP REQ-25 · 전화 벨 · 시스템 ‖ · 끼어들기 · 창 닫힘이 어떤 차례로 와도(하나만 와도 · 두 번 와도 · 간격 %dms) 정지는 한 번이고 벨이나 ‖의 시각이다', async (gap, count) => {
  const others: Step[] = gap < 1000 ? ['멈춤', '끼어들기', '닫힘'] : ['멈춤', '끼어들기']; // 닫힌 지 1초 넘은 뒤의 벨은 창이 없는 것이다(아래 시험)
  const cases = [...subsets(others).flatMap((s) => orders(['벨', ...s])), ['벨', '벨'], ['멈춤', '멈춤', '벨'], ['벨', '멈춤', '멈춤'], ['벨', '멈춤', '벨']] as Step[][];
  const m = fresh();
  const bad: unknown[] = [];
  for (const [n, order] of cases.entries()) {
    const r = await play(order.map((x, i) => [i * gap, x]), { m, t0: T + n * 20_000 });
    const times = order.flatMap((x, i) => (x === '벨' || x === '멈춤' ? [i * gap] : []));
    if (r.stops.length !== 1 || !times.includes(r.stops[0]!) || r.start !== null || r.shown.at(-1)) bad.push([order.join(' → '), r]);
  }
  expect([cases.length, bad]).toEqual([count, []]);
});

test('PiP REQ-25 · 벨만 오면 1.5초를 기다리지 않고 곧바로 벨 시각으로 정지한다 — JS가 20초 늦게 받아도 버리지 않는다', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000));
  syncFromStore(m, T - 500);
  m.notePipState({ state: 'will-start', at: T - 50_000 });
  m.notePipState({ state: 'call-began', at: T });
  const wait = jest.fn(instant);
  const r = await m.handlePipToggle({ playing: false, at: T, call: true }, { sync: async () => undefined, now: () => T + 20_000, wait, run: (a, f, at) => m.runPipToggle(a, f, at, deps()) });
  expect([r, wait.mock.calls]).toEqual(['stop ok', [[50]]]); // 그림 미룸 한 번뿐 — 판정 미룸 없음
  expect(measureStore.get()!.ledger.done).toEqual([expect.objectContaining({ endedAt: iso(T) })]);
});

test('PiP REQ-25 · 창이 없을 때(한 번도 안 뜸 · ✕로 닫은 지 1초 넘음) 온 전화는 측정을 멈추지 않는다', async () => {
  expect(await play([[0, '벨']], { window: false })).toEqual(expect.objectContaining({ stops: [], shown: [true], logs: ['skip'] }));
  expect((await play([[0, '닫힘'], [2000, '벨']])).stops).toEqual([]);
  expect((await play([[0, '닫힘'], [1700, '벨']])).stops).toEqual([1700]); // 양성 대조 — 닫힌(0.8초 뒤) 지 0.9초
});

test('PiP REQ-26 · 통화가 끝나며 iOS가 저절로 부른 ▶는 새 측정을 열지 않는다(통화 끝 앞 · 뒤 · 끼어들기 끝 뒤 — 그 통화의 ‖가 언제 왔든)', async () => {
  for (const steps of [
    [[0, '벨'], [50, '멈춤'], [60_000, '통화 끝'], [60_300, '재생']],
    [[0, '멈춤'], [300, '벨'], [60_000, '재생'], [60_400, '통화 끝']],
    [[0, '벨'], [20, '끼어들기'], [50, '멈춤'], [60_000, '통화 끝'], [63_000, '끼어들기 끝'], [63_100, '재생']],
    // iOS가 벨이 아니라 받을 때 멈춰도 · 두 번 멈춰도 · 통화 끝 바로 뒤에 멈춰도 같다
    [[0, '벨'], [1600, '멈춤'], [60_000, '통화 끝'], [60_300, '재생']],
    [[0, '벨'], [5000, '멈춤'], [60_000, '통화 끝'], [60_300, '재생']],
    [[0, '벨'], [50, '멈춤'], [5000, '멈춤'], [60_000, '통화 끝'], [60_300, '재생']],
    [[0, '벨'], [5000, '끼어들기'], [5050, '멈춤'], [60_000, '통화 끝'], [63_000, '끼어들기 끝'], [63_100, '재생']],
    [[0, '벨'], [3000, '통화 끝'], [3100, '멈춤'], [3400, '재생']],
    // 둘째 전화 — 앞 통화의 「끝」이 남아 있고 이번 「끝」은 ▶보다 한참 늦다
    [[0, '벨'], [50, '멈춤'], [10_000, '통화 끝'], [40_000, '벨'], [45_000, '멈춤'], [60_000, '끼어들기 끝'], [60_100, '재생'], [63_000, '통화 끝']],
  ] as [number, Step][][]) {
    const r = await play(steps);
    expect([r.stops.length, r.start, r.shown.at(-1), r.logs.at(-1)]).toEqual([1, null, false, expect.stringMatching(/^start drop (call|interrupt)-ended$/)]);
  }
});

test('PiP REQ-26 · 통화 뒤 · 통화 중에 사람이 누른 ▶는 첫 번에 새 측정을 열고, 그 통화가 끝나도 이어진다', async () => {
  expect((await play([[0, '벨'], [50, '멈춤'], [60_000, '통화 끝'], [65_000, '재생']])).start).toBe(65_000);
  expect((await play([[0, '벨'], [600_000, '통화 끝'], [600_001, '재생']])).start).toBe(600_001); // 통화 동안 잠든 앱 — ▶가 깨우며 「끝」이 함께 온다
  // 누른 그림도 되돌아가지 않는다 — 끼어들기 중이라도 ▶는 사람이 누른 것이다
  expect(await play([[0, '벨'], [100, '끼어들기'], [30_000, '재생'], [30_300, '통화 끝'], [31_000, '끼어들기 끝']])).toEqual(expect.objectContaining({ stops: [0], start: 30_000, shown: [false, true] }));
  expect((await play([[0, '벨'], [30_000, '재생'], [60_000, '벨']])).stops).toEqual([0, 60_000]); // 통화 중 새 측정에 온 다른 전화는 또 멈춘다
});

test('PiP REQ-26 · 통화 중 · 통화 뒤에 ▶로 새로 잰 측정은 끼어들기의 끝 신호가 없어도 그 뒤 ■ 시각에 멈춘다 — ▶ 뒤에 새로 온 끼어들기의 ■는 지금처럼 버린다', async () => {
  const call: [number, Step][] = [[0, '벨'], [20, '끼어들기'], [50, '멈춤']];
  expect(await play([...call, [30_000, '재생'], [40_000, '멈춤']])).toEqual(expect.objectContaining({ stops: [0, 40_000], start: null, shown: [false, true, false] }));
  expect((await play([...call, [5000, '통화 끝'], [10_000, '재생'], [90_000, '멈춤']])).stops).toEqual([0, 90_000]);
  const r = await play([...call, [30_000, '재생'], [40_000, '끼어들기'], [45_000, '멈춤']]); // 양성 대조 — 새 측정 중에 울린 알람
  expect([r.stops, r.start, r.logs.at(-1)]).toEqual([[0], 30_000, 'stop drop interrupted']);
});

test('PiP REQ-20 · 끼어들기 중에 누른 ▶도 판정(1.5초)을 기다리지 않고 흐르는 그림을 보낸다', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000));
  syncFromStore(m, T - 1000);
  m.syncPip(dash(), T - 500, noop); // 멈춘 창
  m.notePipState({ state: 'interrupt-began', at: T - 30_000 });
  const { wait, release } = gated();
  const job = m.handlePipToggle({ playing: true, at: T }, { sync: async () => undefined, now: now0, wait, run: async () => ({}) });
  await tick();
  expect(lastSent()!.running).toBe(true);
  release();
  await job;
});

// ── PR 1524 검토(2026-12-23) ──
test('PiP REQ-05 · 웹에서 시작한 측정의 ‖ — 서버가 못 받았으면 창은 계속 흐르고, 멈췄으면(응답을 잃어도 다시 읽으면) 「멈춤」이다 · 모드마다 제 서버 정지를 부른다', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(T);
  const offline = async () => Promise.reject(new TypeError('Network request failed'));
  const reply = (status: number, body: unknown = '') => async () => ({ status, ok: status < 400, headers: new Headers(), text: async () => (body === '' ? '' : JSON.stringify(body)) });
  const web = { reading: dash({ reading: T - 60_000 }), study: dash({ study: T - 60_000 }) };
  for (const [name, mode, stop, read, running] of [
    ['오프라인', 'reading', offline, offline, true],
    ['서버 오류', 'study', reply(503), reply(503), true],
    ['응답만 잃음', 'reading', offline, reply(200, dash()), false],
    ['성공', 'study', reply(200), reply(200, dash()), false],
    ['성공 · 다시 읽기 실패', 'reading', reply(200), offline, false],
    ['이미 끝남(409) · 다시 읽기 실패', 'study', reply(409), offline, false],
  ] as const) {
    let m!: PipSync;
    let sync!: typeof import('./measureSync');
    jest.isolateModules(() => {
      m = require('./pipSync');
      sync = require('./measureSync'); // 같은 격리판 — runPipToggle의 기본 deps(진짜 가게 · 읽기 · 서버 정지)가 쓰는 것
    });
    made.push(m);
    const kv = memoryKV();
    kv.map.set('timer:1:state', JSON.stringify({ ledger: { active: null, done: [] }, base: { d: web[mode], at: T - 1000, sentAt: T - 1300, seq: 1 } }));
    await sync.measureStore.open(kv, 1);
    const calls: string[] = [];
    jest.spyOn(globalThis, 'fetch').mockImplementation((async (url: string) => {
      calls.push(url.replace(/^https?:\/\/[^/]+/, ''));
      return url.endsWith('/stop') ? stop() : read();
    }) as never);
    const paint = async () => {
      const s = sync.measureStore.get()!;
      m.syncPip(effectiveDashboard(s.base!, s.ledger, T, sync.confirmedOf(s)).d, T, noop);
    };
    await paint();
    expect([name, m.lastPipFrame()!.running]).toEqual([name, true]); // 양성 대조 — 누르기 전엔 흐른다
    const r = await m.handlePipToggle({ playing: false, at: T }, { sync: paint, now: now0, wait: instant });
    expect([name, m.lastPipFrame()!.running, r === 'stop ok']).toEqual([name, running, /^(성공|이미)/.test(name)]);
    expect([name, calls[0], calls.length]).toEqual([name, mode === 'study' ? '/api/study/stop' : '/api/sessions/stop', 2]); // 정지 하나 · 다시 읽기 하나
    await sync.measureStore.close();
  }
});

test('PiP REQ-09 · 앱이 뒤에서 앞으로 오면(foreground) 흐르는 창의 소리 세션을 다시 잡는다 — 멈춘 창 · 다른 신호는 부르지 않는다', () => {
  const m = fresh();
  m.syncPip(dash({ reading: T - 60_000 }), T, noop);
  for (const state of ['resign', 'background', 'active']) m.notePipState({ state, at: T + 1000 });
  expect(mockNative!.reassertAudio).not.toHaveBeenCalled(); // 제어 센터(resign · active)는 말로 쓰기가 쥔 세션을 빼앗지 않는다
  m.notePipState({ state: 'foreground', at: T + 2000 });
  expect(mockNative!.reassertAudio).toHaveBeenCalledTimes(1);
  m.syncPip(dash(), T, noop); // 멈춘 창
  m.notePipState({ state: 'foreground', at: T + 3000 });
  expect(mockNative!.reassertAudio).toHaveBeenCalledTimes(1);
});

test('PiP REQ-31 · 잠금이 풀리면(protected-on) 멈춘 창도 한 번 다시 그린다 — 잠근 동안 iOS가 지운 그림을 초침이 없어 아무도 되살리지 않는다', () => {
  const m = fresh();
  m.syncPip(dash({ reading: T - 60_000 }), T, noop);
  m.syncPip(dash(), T, noop); // 멈춘 창
  mockNative!.update.mockClear();
  m.notePipState({ state: 'protected-off', at: T + 1000 });
  expect(mockNative!.update).not.toHaveBeenCalled();
  m.notePipState({ state: 'protected-on', at: T + 300_000 });
  expect(mockNative!.update.mock.calls).toEqual([[expect.objectContaining({ running: false })]]);
});
