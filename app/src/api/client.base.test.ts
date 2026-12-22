// client가 고른 주소로 보내는가(시험 환경 설계 2026-12-14) — 번들 ID · Metro 주소 모의가 client.test.ts와 섞이지 않게 따로 둔다.
import { DEV_BUNDLE_ID } from '../lib/auth/keys';

type Client = typeof import('./client');

const fetchMock = jest.fn();
global.fetch = fetchMock as unknown as typeof fetch;
const getItemAsync = jest.fn(async () => 'tok');

function load(bundleId: string, hostUri: string | undefined): Client {
  let client!: Client;
  jest.isolateModules(() => {
    jest.doMock('expo-application', () => ({ applicationId: bundleId }));
    jest.doMock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { hostUri } } }));
    jest.doMock('expo-secure-store', () => ({ getItemAsync, setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
    client = require('./client');
  });
  return client;
}

const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);

beforeEach(() => {
  fetchMock.mockReset();
  getItemAsync.mockClear();
  logSpy.mockClear();
});

describe('시험 서버 주소', () => {
  test('REQ-02 · 주소가 없으면 토큰을 읽지도 보내지도 않고 ApiError(0) — 문구가 화면에 뜬다', async () => {
    const c = load(DEV_BUNDLE_ID, undefined);
    fetchMock.mockResolvedValue({ ok: true, status: 200, headers: new Headers(), text: async () => '{}' } as Response);
    const e = await c.request('/api/books').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(c.ApiError);
    expect((e as InstanceType<Client['ApiError']>).status).toBe(0);
    expect(c.failText(e, 'X')).not.toBe('X');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getItemAsync).not.toHaveBeenCalled();
  });

  test('REQ-02 · 개발 바이너리에 운영 주소 env가 오면 client도 거부한다(env를 apiBaseFor로 넘기는 배선)', async () => {
    // jest 변환(babel-jest)은 EXPO_PUBLIC_*을 값으로 박지 않는다 — 이 대입이 모듈 로드 때 읽힌다
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://booktimer.app';
    try {
      const c = load(DEV_BUNDLE_ID, '192.168.0.5:8082');
      fetchMock.mockResolvedValue({ ok: true, status: 200, headers: new Headers(), text: async () => '{}' } as Response);
      const e = await c.request('/api/books').catch((x: unknown) => x);
      expect((e as InstanceType<Client['ApiError']>).status).toBe(0);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(getItemAsync).not.toHaveBeenCalled();
    } finally {
      delete process.env.EXPO_PUBLIC_API_BASE_URL;
    }
  });

  test('REQ-01 · 개발 바이너리는 Metro 호스트 8080으로 보낸다', async () => {
    const c = load(DEV_BUNDLE_ID, '192.168.0.5:8082');
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers(), text: async () => '{}' } as Response);
    await c.request('/api/books');
    expect(fetchMock.mock.calls[0][0]).toBe('http://192.168.0.5:8080/api/books');
  });

  test('REQ-04 · 개발 바이너리는 실릴 때 [api] base 줄을 한 번 찍는다', () => {
    load(DEV_BUNDLE_ID, '192.168.0.5:8082');
    const lines = logSpy.mock.calls.filter((a) => String(a[0]).startsWith('[api] base'));
    expect(lines).toEqual([['[api] base http://192.168.0.5:8080']]);
  });

  test('REQ-04 · 출시 바이너리는 [api] base 줄을 찍지 않는다', () => {
    load('com.goospel.chaeksaenggeul', '192.168.0.5:8082');
    expect(logSpy.mock.calls.filter((a) => String(a[0]).startsWith('[api] base'))).toEqual([]);
  });
});
