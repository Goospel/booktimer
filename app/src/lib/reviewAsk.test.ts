// 1.4.0 유입(설계 2026-12-16 §5.8 · T3) — Apple 리뷰 창은 쪽지 3개+ 또는 목표 연속 7일+에서 평생 한 번. 못 쓰는 환경이면 부르지도 기록하지도 않는다.
import { ASKED_KEY, maybeAskReview, noteMade, NOTES_KEY, shouldAsk } from './reviewAsk';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, setItem: jest.fn(), removeItem: jest.fn() })); // 기본값 자리만 — 시험은 가짜 칸을 넘긴다

const kv = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: async (k: string) => m.get(k) ?? null,
    setItem: async (k: string, v: string) => void m.set(k, v),
  };
};
const fakeReview = (available: boolean) => {
  const r = { calls: 0, isAvailableAsync: async () => available, requestReview: async () => void r.calls++ };
  return r;
};

describe('1.4.0 응원 (설계 2026-12-16) · 리뷰 요청', () => {
  test('REQ-14 · 쪽지 2 · 연속 6이면 묻지 않는다 / 쪽지 3이면 묻는다 / 연속 7이면 묻는다 / 이미 물었으면 묻지 않는다', () => {
    expect(shouldAsk({ notes: 2, streak: 6, asked: false })).toBe(false);
    expect(shouldAsk({ notes: 3, streak: 0, asked: false })).toBe(true);
    expect(shouldAsk({ notes: 0, streak: 7, asked: false })).toBe(true);
    expect(shouldAsk({ notes: 9, streak: 9, asked: true })).toBe(false);
  });

  test('REQ-14 · 조건이 맞고 쓸 수 있으면 한 번 부르고 기록한다 — 두 번째는 부르지 않는다', async () => {
    const store = kv({ [NOTES_KEY]: '3' });
    const review = fakeReview(true);
    await maybeAskReview(0, { store, review });
    expect(review.calls).toBe(1);
    expect(store.m.get(ASKED_KEY)).toBeTruthy();
    await maybeAskReview(9, { store, review });
    expect(review.calls).toBe(1);
  });

  test('REQ-14 · 조건이 안 맞으면 부르지 않고 기록하지 않는다(쪽지 2 · 연속 6)', async () => {
    const store = kv({ [NOTES_KEY]: '2' });
    const review = fakeReview(true);
    await maybeAskReview(6, { store, review });
    expect(review.calls).toBe(0);
    expect(store.m.has(ASKED_KEY)).toBe(false);
    await maybeAskReview(7, { store, review }); // 양성 대조 — 연속 7이면 같은 칸으로 부른다
    expect(review.calls).toBe(1);
  });

  test('REQ-14 · noteMade는 하나씩 센다(없으면 0부터)', async () => {
    const store = kv();
    await noteMade(store);
    expect(store.m.get(NOTES_KEY)).toBe('1');
    await noteMade(store);
    await noteMade(store);
    expect(store.m.get(NOTES_KEY)).toBe('3');
  });

  test('REQ-15 · 쓸 수 없으면(isAvailableAsync false) 부르지 않고 기록하지 않는다', async () => {
    const store = kv({ [NOTES_KEY]: '5' });
    const review = fakeReview(false);
    await maybeAskReview(9, { store, review });
    expect(review.calls).toBe(0);
    expect(store.m.has(ASKED_KEY)).toBe(false);
  });

  test('REQ-15 · 리뷰 창이 던져도 maybeAskReview는 던지지 않는다(부르는 자리는 void)', async () => {
    const store = kv({ [NOTES_KEY]: '3' });
    const review = { isAvailableAsync: async () => true, requestReview: () => Promise.reject(new Error('no scene')) };
    await expect(maybeAskReview(0, { store, review })).resolves.toBeUndefined();
  });
});
