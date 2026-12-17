// 리뷰 요청(1.4.0 · 설계 2026-12-16 §5.8) — Apple 리뷰 창(StoreKit)만 부른다. 단추로는 부르지 않고, 이 기기에서 평생 한 번.
// 순간은 둘: 새 쪽지 3개 이상에서 쪽지를 남기고 나올 때 · 목표 연속 7일 이상에서 홈 측정을 멈춘 직후.
// 모듈이 없는 바이너리(1.4.0 전 개발 클라이언트 · 옛 출시판)에서도 홈 · 쪽지가 떠야 한다 — 패키지 JS(expo-store-review)는 import 때
// requireNativeModule로 던지므로 값으로 가져오지 않고 네이티브 모듈을 선택으로 읽는다(말로 쓰기 REQ-513과 같은 꼴). 없으면 「쓸 수 없음」.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';

export const NOTES_KEY = 'review.notes'; // 이 기기에서 만든 새 쪽지 수
export const ASKED_KEY = 'review.askedAt'; // 부른 시각 — 있으면 다시 부르지 않는다

type KV = { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void> };
export type Review = { isAvailableAsync(): Promise<boolean>; requestReview(): Promise<void> };

/** 네이티브 모듈이 없으면 쓸 수 없음 — 부르지도 기록하지도 않는다(REQ-15와 같은 갈래) */
export function reviewOf(native: Review | null): Review {
  return native ?? { isAvailableAsync: async () => false, requestReview: async () => undefined };
}

export function shouldAsk(s: { notes: number; streak: number; asked: boolean }): boolean {
  return !s.asked && (s.notes >= 3 || s.streak >= 7);
}

// shortcut: 이 기기의 온라인 첫 저장만 센다(오프라인으로 만들어 나중에 보낸 쪽지 · 웹 쪽지 · 나오면서 처음 저장된 쪽지의 순서는 어긋날 수 있다) — 「세 번째 즈음」이면 되므로. 정확히 세야 하면 서버 쪽지 수로
export async function noteMade(store: KV = AsyncStorage): Promise<void> {
  const n = Number((await store.getItem(NOTES_KEY)) ?? '0') || 0;
  await store.setItem(NOTES_KEY, String(n + 1));
}

/** 조건이 맞고 리뷰 창을 쓸 수 있을 때만 부르고 기록한다(REQ-15: 못 쓰면 기록하지 않는다). 부르는 자리는 void라 던지지 않는다 */
export async function maybeAskReview(streak: number, deps?: { store: KV; review: Review }): Promise<void> {
  try {
    const { store, review } = deps ?? { store: AsyncStorage, review: reviewOf(requireOptionalNativeModule<Review>('ExpoStoreReview')) };
    const notes = Number((await store.getItem(NOTES_KEY)) ?? '0') || 0;
    if (!shouldAsk({ notes, streak, asked: (await store.getItem(ASKED_KEY)) !== null })) return;
    if (!(await review.isAvailableAsync())) return;
    await review.requestReview();
    await store.setItem(ASKED_KEY, new Date().toISOString());
  } catch {
    // 리뷰 창은 덤이다 — 실패해도 화면 흐름을 막지 않는다
  }
}
