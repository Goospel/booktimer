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
  footer: '읽는 중 · 오늘',
  goalLabel: '',
  running: true,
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

test('PiP REQ-11 · clearPip은 update(null)을 부르고 다시 맞추기 타이머 · 신호 기록을 지운다', () => {
  jest.useFakeTimers({ now: T });
  const m = fresh();
  const resync = jest.fn();
  m.syncPip(dash({ reading: T - 60_000 }), T, resync);
  m.notePipState({ state: 'started', at: T });
  m.clearPip();
  expect(mockNative!.update).toHaveBeenLastCalledWith(null);
  expect([m.pipMarks(), m.lastPipFrame()]).toEqual([{}, null]);
  jest.advanceTimersByTime(48 * 3600_000);
  expect(resync).not.toHaveBeenCalled();
});

test('PiP REQ-01 · syncPip은 처음 한 번만 configure(네이티브 설정만)하고 흐르는 창 값을 update에 넘기며 타이머를 건다', () => {
  jest.useFakeTimers({ now: T });
  const m = fresh();
  const resync = jest.fn();
  const start = T - 60_000;
  m.syncPip(dash({ reading: start }), T, resync);
  m.syncPip(dash({ reading: start }), T, resync);
  expect(mockNative!.configure.mock.calls).toEqual([[{ back: true, size: 40, alpha: 1, mix: true, silent: false, linear: true, live: true, tb: true, prohibit: false }]]);
  const midnight = new Date(2026, 11, 22).getTime();
  expect(mockNative!.update).toHaveBeenLastCalledWith({
    mode: 'reading',
    title: '데미안',
    footer: '읽는 중 · 오늘',
    goalLabel: '목표 1시간',
    running: true,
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

test('PiP REQ-12 · ‖ 뒤 미룸 창 안에 will-stop이 오면 원장을 바꾸지 않고 「stop drop will-stop」', async () => {
  const m = fresh();
  const start = T - 60_000;
  const ledger = readingLedger(start);
  await openWith(ledger);
  syncFromStore(m, T);
  const sync = jest.fn(async () => undefined);
  const wait = jest.fn(async () => m.notePipState({ state: 'will-stop', at: T + 400 })); // 기다리는 동안 시스템이 창을 닫는다(✕ · 다른 PiP)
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

test('PiP REQ-13 · 700ms 안 두 번째 누름은 원장을 한 번만 바꾸고 「skip」', async () => {
  const m = fresh();
  await openWith(readingLedger(T - 60_000));
  syncFromStore(m, T);
  const run = jest.fn((a: 'start' | 'stop', f: PipFrame, at: number) => m.runPipToggle(a, f, at, deps()));
  const sync = async () => undefined; // 창을 다시 맞추지 않는다 — 두 번째 누름도 「흐르는 창」을 본다. 거르는 것은 문이다
  const opts = { sync, now: () => T + 300, wait: instant, run };
  const first = m.handlePipToggle({ playing: false, at: T }, opts);
  const second = m.handlePipToggle({ playing: false, at: T + 300 }, opts);
  expect([await first, await second]).toEqual(['stop ok', 'skip']);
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
