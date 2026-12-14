// API 주소 고르기(시험 환경 설계 2026-12-14) — 개발 바이너리는 PC 시험 서버만, 출시 바이너리는 운영만.
import { DEV_BUNDLE_ID } from '../lib/auth/keys';
import { apiBaseFor } from './baseUrl';

const PROD_ID = 'com.goospel.chaeksaenggeul';

describe('시험 서버 주소', () => {
  test('REQ-03 · 출시 바이너리는 env · Metro 주소가 있어도 운영 주소', () => {
    expect(apiBaseFor(PROD_ID, 'http://192.168.0.5:8080', '192.168.0.5:8082')).toBe('https://booktimer.app');
    expect(apiBaseFor(null, 'http://192.168.0.5:8080', '192.168.0.5:8082')).toBe('https://booktimer.app');
    expect(apiBaseFor(undefined, undefined, undefined)).toBe('https://booktimer.app');
  });

  test('REQ-01 · 개발 바이너리는 Metro 호스트의 8080', () => {
    expect(apiBaseFor(DEV_BUNDLE_ID, undefined, '192.168.0.5:8082')).toBe('http://192.168.0.5:8080');
    expect(apiBaseFor(DEV_BUNDLE_ID, '', 'localhost:8082')).toBe('http://localhost:8080'); // 빈 env = 없음
  });

  test('REQ-01 · 개발 바이너리는 운영이 아닌 env를 먼저 쓴다(끝 슬래시 뗌)', () => {
    expect(apiBaseFor(DEV_BUNDLE_ID, 'http://192.168.0.9:8081/', '192.168.0.5:8082')).toBe('http://192.168.0.9:8081');
  });

  test('REQ-02 · 개발 바이너리는 운영 주소 env를 거부한다', () => {
    for (const env of ['https://booktimer.app', 'https://WWW.BookTimer.app/', 'http://booktimer.click', 'https://api.booktimer.app:443', 'booktimer.app']) {
      // Metro 주소가 있어도 그쪽으로 몰래 돌지 않는다
      expect([env, apiBaseFor(DEV_BUNDLE_ID, env, '192.168.0.5:8082')]).toEqual([env, null]);
    }
  });

  test('REQ-02 · 개발 바이너리에 주소가 하나도 없으면 null — 운영으로 떨어지지 않는다', () => {
    expect(apiBaseFor(DEV_BUNDLE_ID, undefined, undefined)).toBeNull();
    expect(apiBaseFor(DEV_BUNDLE_ID, '', '')).toBeNull();
  });
});
