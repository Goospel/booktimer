// PiP 창 사건 배선(설계 2026-12-22 §5.2) — 판정은 pip.test · pipSync.test가 본다. 여기는 훅이 신호 기록과 「창 하나에 한 번」을 실제로 거치는지만.
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
// 훅을 그리지 않고 한 번 부른다 — 효과는 곧바로 돈다(이 레포엔 훅 렌더 도구가 없다)
jest.mock('react', () => ({ ...jest.requireActual('react'), useEffect: (f: () => void) => void f(), useRef: (current: unknown) => ({ current }) }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (h: string) => mockPush(h), replace: jest.fn() }, usePathname: () => '/' }));
const mockOn: Record<string, (e: object) => void> = {};
jest.mock('../../modules/pip', () => ({
  native: {
    isSupported: () => true,
    configure: async () => undefined,
    update: async () => undefined,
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

test('PiP REQ-07 · 사건 배선: 우리가 닫은(stop-call) 창의 restore는 화면을 열지 않고, 확대 단추면 restore가 두 번 와도 여백을 한 장만 연다', () => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  syncPip(reading, T, () => undefined);
  usePipEvents();
  const state = (s: string, at: number) => mockOn.onState({ state: s, at });
  const restore = (at: number) => mockOn.onRestore({ appState: 'active', at });
  state('will-start', T);
  state('stop-call', T + 5000);
  restore(T + 5020);
  expect(mockPush.mock.calls).toEqual([]);
  state('will-start', T + 9000);
  restore(T + 12_000);
  restore(T + 12_001);
  expect(mockPush.mock.calls).toEqual([['/margin/7']]);
});
