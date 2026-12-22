// PiP 창 사건 배선(설계 2026-12-22 전화 · 확대 · 그림 §3) — 판정은 pip.test · pipSync.test가 본다. 여기는 훅이 네이티브 신호를 실제로 잇는지만.
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
// 훅을 그리지 않고 한 번 부른다 — 효과는 곧바로 돈다(이 레포엔 훅 렌더 도구가 없다)
jest.mock('react', () => ({ ...jest.requireActual('react'), useEffect: (f: () => void) => void f() }));
const mockOn: Record<string, (e: object) => void> = {};
const mockUpdate = jest.fn(async (_: unknown) => undefined);
jest.mock('../../modules/pip', () => ({
  native: {
    isSupported: () => true,
    configure: async () => undefined,
    update: (f: unknown) => mockUpdate(f),
    addListener: (name: string, f: (e: object) => void) => {
      mockOn[name] = f;
      return { remove: () => undefined };
    },
  },
}));
jest.mock('./surfaceSync', () => ({ syncSurfacesNow: async () => undefined }));

import type { Dashboard } from '../api/types';
import { clearPip, syncPip } from './pipSync';
import { usePipEvents } from './usePipEvents';

const T = new Date(2026, 11, 22, 13, 5).getTime();
const reading = {
  todayGoalSeconds: 0,
  todayReadSeconds: 0,
  hasActiveSession: true,
  activeStartedAt: new Date(T - 60_000).toISOString(),
  activeBookTitle: '데미안',
  activeBook: { id: 7, title: '데미안' },
  study: { hasActiveSession: false, activeStartedAt: null, activeBook: null },
} as unknown as Dashboard;

afterEach(() => {
  clearPip(); // 다시 맞추기 타이머가 jest를 붙잡지 않게
  jest.restoreAllMocks();
});

test('PiP REQ-25 · 사건 배선: 떠 있는 창에 전화 벨 신호(call-began)가 오면 누름 없이도 그 시각에 멈춘 창을 보낸다 — 다른 신호는 멈추지 않는다', async () => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  syncPip(reading, T, () => undefined);
  usePipEvents();
  expect(Object.keys(mockOn).sort()).toEqual(['onState', 'onToggle']); // 확대 · 아이콘으로 돌아와도 JS가 화면을 옮길 자리가 없다(REQ-27)
  const last = () => mockUpdate.mock.calls.at(-1)![0] as { running: boolean; originMs: number };
  mockOn.onState({ state: 'will-start', at: T });
  mockOn.onState({ state: 'interrupt-began', at: T + 5000 });
  await new Promise((ok) => setTimeout(ok, 80));
  expect(last().running).toBe(true); // 양성 대조 — 알람 · 시리는 멈추지 않는다
  mockOn.onState({ state: 'call-began', at: T + 9000, detail: 'out=0 conn=0' });
  await new Promise((ok) => setTimeout(ok, 80));
  expect(last()).toEqual(expect.objectContaining({ running: false, originMs: T + 9000 }));
});
