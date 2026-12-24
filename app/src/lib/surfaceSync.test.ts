// 타이머 오프라인 T0(설계 2026-11-02 §6.8) — 위젯 · Live Activity · 알림은 루트 한 곳이 가게 값으로, 한 번에 하나씩 맞춘다(REQ-363).
// Live Activity는 상태 있는 가짜다 — start가 인스턴스를 남기고 getInstances가 그것을 돌려준다(겹친 두 판이 둘 다 「없음」을 보는지 잰다).
const mockInstances: { end: () => Promise<void> }[] = [];
const mockStart = jest.fn(() => void mockInstances.push({ end: async () => void mockInstances.splice(0) }));
jest.mock('../../widgets/ReadingActivity', () => ({ __esModule: true, default: { getInstances: () => [...mockInstances], start: () => mockStart() } }));
jest.mock('../../widgets/ReadingWidget', () => ({ __esModule: true, default: { updateSnapshot: jest.fn(), updateTimeline: jest.fn() } }));
// 기억하는 가짜 — 띄운 LA 값(KEY)을 돌려줘야 뒤 판이 「같은 활동」으로 보고 그대로 둔다(늘 null이면 restart 길을 타 거짓 Red가 난다)
const mockKv = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async (k: string) => mockKv.get(k) ?? null,
  setItem: async (k: string, v: string) => void mockKv.set(k, v),
  removeItem: async (k: string) => void mockKv.delete(k),
}));
jest.mock('./notify', () => ({ syncReminders: jest.fn(async () => {}), cancelReminders: jest.fn(async () => {}) }));
jest.mock('../api/client', () => ({ session: { token: jest.fn() } }));
// PiP 창(설계 2026-12-20 T5) — 판정은 pipSync.test가 본다. 여기는 한 판마다 불리는지만
jest.mock('./pipSync', () => ({ syncPip: jest.fn(), clearPip: jest.fn() }));

import { Platform } from 'react-native';

import ReadingWidget from '../../widgets/ReadingWidget';
import { session } from '../api/client';
import type { Dashboard } from '../api/types';
import type { KV } from './draftSync';
import { begin, end } from './measureLedger';
import { measureStore } from './measureSync';
import { syncReminders } from './notify';
import { syncPip } from './pipSync';
import { startSurfaceSync, stopSurfaceSync, syncSurfacesNow } from './surfaceSync';
import { syncSurfaces } from './surfaces';
import type { Base } from './visibleDashboard';

const token = session.token as jest.Mock;
const timeline = ReadingWidget.updateTimeline as jest.Mock;
const reminders = syncReminders as jest.Mock;
const kv: KV = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {}, getAllKeys: async () => [] };
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((ok) => (resolve = ok));
  return { promise, resolve };
}
const tick = () => new Promise((r) => setImmediate(r));

const dash = (todayReadSeconds: number, activeStartedAt: string | null = null) =>
  ({
    todayReadSeconds,
    todayGoalSeconds: 30 * 60,
    hasActiveSession: activeStartedAt !== null,
    activeStartedAt,
    activeBookTitle: activeStartedAt ? '데미안' : null,
    graph: { goalStreak: 5 },
    study: { hasActiveSession: false, activeStartedAt: null, activeBook: null },
  }) as unknown as Dashboard;
const baseOf = (d: Dashboard, at = Date.now()): Base => ({ d, at, sentAt: at, seq: 1 });
const setBase = (b: Base) => measureStore.update((s) => ({ ...s, base: b }), 1);
const minutesOf = (call: unknown[]) => (call[0] as { props: { todayMinutes: number } }[])[0].props.todayMinutes;

beforeEach(async () => {
  token.mockReset().mockResolvedValue('x');
  timeline.mockClear();
  reminders.mockReset().mockResolvedValue(undefined);
  mockStart.mockClear();
  mockInstances.splice(0);
  mockKv.clear();
  await measureStore.open(kv, 1);
});
afterEach(async () => {
  stopSurfaceSync();
  jest.restoreAllMocks();
  await measureStore.close();
});

test('REQ-363 · 맞추는 중에 두 번 바뀌면 끝난 뒤 마지막 값으로 한 번만 더 맞춘다', async () => {
  await setBase(baseOf(dash(10 * 60)));
  const hold = deferred<string>();
  token.mockReturnValueOnce(hold.promise); // 첫 판이 토큰 확인에서 매달린다
  startSurfaceSync();
  await tick();
  await setBase(baseOf(dash(20 * 60)));
  await setBase(baseOf(dash(30 * 60)));
  hold.resolve('x');
  // 줄에 선 판은 가게 구독만으로 돈다 — 손으로 부르면 구독 줄을 빼도 초록이다
  await tick();
  await tick();
  expect(timeline).toHaveBeenCalledTimes(2);
  expect(minutesOf(timeline.mock.calls[0])).toBe(10);
  expect(minutesOf(timeline.mock.calls[1])).toBe(30);
});

test('REQ-363 · 겹쳐 불려도 Live Activity를 둘 띄우지 않는다', async () => {
  const d = dash(0, new Date(Date.now() - 60_000).toISOString());
  // 양성 대조 — 줄 없이 겹쳐 부르면 둘 다 「활동 없음」을 보고 둘을 띄운다(가짜가 겹침을 잡는다)
  await Promise.all([syncSurfaces(d), syncSurfaces(d)]);
  expect(mockStart).toHaveBeenCalledTimes(2);

  mockStart.mockClear();
  mockInstances.splice(0);
  mockKv.clear();
  token.mockClear();
  await setBase(baseOf(d));
  // 첫 판을 「없음」을 본 뒤 · 띄우기 직전(두 번째 토큰 확인)에 붙잡는다 — 그사이 부른 두 번째 판은 줄을 서야 한다
  const hold = deferred<string>();
  token.mockResolvedValueOnce('x').mockReturnValueOnce(hold.promise);
  const first = syncSurfacesNow();
  await tick();
  expect(token).toHaveBeenCalledTimes(2); // 첫 판이 시작됐고(합류 불가) 띄우기 직전에 매달렸다
  const second = syncSurfacesNow();
  await tick();
  hold.resolve('x');
  await Promise.all([first, second]);
  expect(mockStart).toHaveBeenCalledTimes(1);
  expect(mockInstances).toHaveLength(1);
});

test('REQ-363 · 맞추는 값은 맞추는 순간의 시각으로 굴린다(어제 받은 값 · 오늘 맞춤 → 오늘 값)', async () => {
  const yesterday = new Date(2026, 9, 30, 21, 0).getTime();
  const today = new Date(2026, 9, 31, 10, 0).getTime();
  await setBase(baseOf(dash(34 * 60), yesterday));
  jest.spyOn(Date, 'now').mockReturnValue(today);
  await syncSurfacesNow();
  const entries = timeline.mock.calls[0][0] as { date: Date; props: { dateLabel: string; todayMinutes: number } }[];
  expect(entries[0].date.getTime()).toBe(today);
  expect(entries[0].props).toMatchObject({ dateLabel: '10월 31일', todayMinutes: 0 });
  expect(reminders).toHaveBeenCalledTimes(1);
  expect(reminders.mock.calls[0][0].todayReadSeconds).toBe(0);
  expect(reminders.mock.calls[0][1].getTime()).toBe(today);
});

test('REQ-363 리뷰 · iOS가 아닌 기기도 기준 값으로 알림을 맞춘다(위젯 · LA는 iOS만 — syncSurfaces가 알림 전에 돌아온다)', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await setBase(baseOf(dash(12 * 60)));
  await syncSurfacesNow();
  expect(timeline).toHaveBeenCalledTimes(0);
  expect(reminders).toHaveBeenCalledTimes(1);
  expect(reminders.mock.calls[0][0].todayReadSeconds).toBe(12 * 60);
});

test('REQ-363 · 기준 값이 없으면 알림을 null로 맞춘다 · syncSurfacesNow는 그 판이 끝나야 돌아온다', async () => {
  const hold = deferred<void>();
  reminders.mockReturnValueOnce(hold.promise);
  let done = false;
  const p = syncSurfacesNow().then(() => (done = true));
  await tick();
  expect(reminders).toHaveBeenCalledWith(null);
  expect(timeline).toHaveBeenCalledTimes(0);
  expect(done).toBe(false);
  hold.resolve();
  await p;
  expect(done).toBe(true);
});

test('REQ-363 · 가게가 닫혀 있으면(로그아웃 중 — 세션 정리 전) 아무것도 맞추지 않는다 · 열린 가게면 맞춘다', async () => {
  await measureStore.close();
  await syncSurfacesNow();
  expect(reminders).toHaveBeenCalledTimes(0);
  expect(timeline).toHaveBeenCalledTimes(0);
  await measureStore.open(kv, 1); // 양성 대조 — 기준 값 없음이면 null로 맞춘다
  await syncSurfacesNow();
  expect(reminders).toHaveBeenCalledWith(null);
});

test('REQ-378 리뷰 · 확인 안 된 기준 값이면 웹 시작 서버 진행 중을 표면에서도 내린다 · 확인된 값이면 그대로', async () => {
  jest.replaceProperty(Platform, 'OS', 'android'); // 알림 인자 = 맞춘 보이는 값(iOS도 같은 값을 syncSurfaces에 넘긴다)
  const web = dash(10 * 60, new Date(Date.now() - 60_000).toISOString());
  await measureStore.update((s) => ({ ...s, base: baseOf(web), failedSeq: 2 }), 1); // 기준 값(순번 1)보다 늦게 보낸 읽기가 실패했다
  await syncSurfacesNow();
  expect(reminders.mock.calls.at(-1)![0]).toMatchObject({ hasActiveSession: false, activeStartedAt: null });
  await measureStore.update((s) => ({ ...s, failedSeq: 0 }), 1); // 양성 대조 — 확인된 값
  await syncSurfacesNow();
  expect(reminders.mock.calls.at(-1)![0]).toMatchObject({ hasActiveSession: true, activeStartedAt: web.activeStartedAt });
});

// 타이머 오프라인 T2 — 오프라인 시작 · 정지도 잠금화면 · 위젯 · 알림이 따른다(목표 6의 lib 게이트 · 기기 쪽은 U-165 ①)
test('REQ-363 · (T2) 원장에 시작을 적으면 표면을 그 시작 시각으로, 끝내면 측정 없음으로 맞춘다', async () => {
  const d = { ...dash(10 * 60), readingBooks: [], wantToReadBooks: [] } as unknown as Dashboard;
  await setBase(baseOf(d));
  startSurfaceSync();
  await tick();
  await tick();
  const startedAt = Date.now() - 1000;
  mockStart.mockClear();
  reminders.mockClear();
  await measureStore.update((s) => ({ ...s, ledger: begin(s.ledger, { mode: 'reading', at: startedAt, bookId: null, bookTitle: '데미안' }) }), 1);
  await tick();
  await tick();
  const on = reminders.mock.calls.at(-1)![0] as Dashboard;
  expect(on).toMatchObject({ hasActiveSession: true, activeStartedAt: new Date(startedAt).toISOString(), activeBookTitle: '데미안' });
  expect(mockStart).toHaveBeenCalledTimes(1); // 잠금화면 「읽는 중」
  reminders.mockClear();
  await measureStore.update((s) => ({ ...s, ledger: end(s.ledger, Date.now()) }), 1);
  await tick();
  await tick();
  const off = reminders.mock.calls.at(-1)![0] as Dashboard;
  expect(off).toMatchObject({ hasActiveSession: false, activeStartedAt: null });
  expect(mockInstances).toHaveLength(0); // 활동이 끝났다
});

// ── PiP 창(설계 2026-12-20 T5) — 창은 위젯 · LA와 같은 판 · 같은 값 · 같은 시각으로 맞춘다 ──
test('PiP REQ-01 · 한 판마다 syncPip을 같은 대시보드 · 같은 시각으로 부른다(iOS) · iOS 밖에선 부르지 않는다', async () => {
  const pip = (syncPip as jest.Mock).mockClear();
  await setBase(baseOf(dash(12 * 60)));
  await syncSurfacesNow();
  expect(pip).toHaveBeenCalledTimes(1);
  const [d, t] = pip.mock.calls[0];
  expect(d.todayReadSeconds).toBe(12 * 60);
  // 위젯에 넘긴 값 · 시각과 같다 — 창 숫자와 위젯 숫자가 다른 판에서 갈리지 않게
  expect(reminders.mock.calls[0][0]).toBe(d);
  expect(reminders.mock.calls[0][1].getTime()).toBe(t);
  jest.replaceProperty(Platform, 'OS', 'android');
  pip.mockClear();
  await syncSurfacesNow();
  expect(pip).toHaveBeenCalledTimes(0);
});

test('PiP REQ-01 · syncSurfaces가 던져도 syncPip은 불린다(먼저 부른다)', async () => {
  const pip = (syncPip as jest.Mock).mockClear();
  token.mockImplementation(() => { throw new Error('native'); }); // 판을 통째로 깨뜨린다
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  await setBase(baseOf(dash(5 * 60)));
  await syncSurfacesNow();
  expect(timeline).toHaveBeenCalledTimes(0); // 그 판의 위젯은 빠졌다
  expect(pip).toHaveBeenCalledTimes(1);
});

test('PiP REQ-25 · 잠긴 폰(키체인 읽기가 던진다)에서 멈춰도 그 판에 Live Activity를 끝내고 알림을 맞춘다', async () => {
  const d = { ...dash(10 * 60), readingBooks: [], wantToReadBooks: [] } as unknown as Dashboard;
  await setBase(baseOf(d));
  const startedAt = Date.now() - 1000;
  await measureStore.update((s) => ({ ...s, ledger: begin(s.ledger, { mode: 'reading', at: startedAt, bookId: null, bookTitle: '데미안' }) }), 1);
  await syncSurfacesNow();
  expect(mockInstances).toHaveLength(1);
  token.mockRejectedValue(new Error('locked'));
  reminders.mockClear();
  await measureStore.update((s) => ({ ...s, ledger: end(s.ledger, Date.now()) }), 1);
  await syncSurfacesNow();
  expect(mockInstances).toHaveLength(0);
  expect(reminders.mock.calls.at(-1)![0]).toMatchObject({ hasActiveSession: false });
});
