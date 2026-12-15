// 앱 안 구매(StoreKit 2) 다리 — 표면만 둔다. 판단은 app/src/lib/iap.ts(설계 2026-12-16 §5.2 · §5.3).
// 바이너리에 모듈이 없으면(jest · 1.4.0 이전 바이너리) null — 쓰는 쪽(storeOf)이 상품 0 · 'unavailable'로 받는다.
import { requireOptionalNativeModule } from 'expo';

/** 네이티브가 넘기는 거래 — id · originalId는 UInt64를 문자열로. jws = VerificationResult.jwsRepresentation(모임 서버가 검증) */
export type Tx = { id: string; originalId: string; productId: string; jws: string; verified: boolean; revoked: boolean };

export type NativeStoreKit = {
  /** 없는 id는 빠진다 */
  products(ids: string[]): Promise<{ id: string; displayName: string; displayPrice: string; type: string }[]>;
  /** token = 구매 연결값(UUID 문자열) 또는 null — 늘 두 인자로 부른다. UUID가 아니면 reject */
  purchase(id: string, token: string | null): Promise<{ status: 'success'; tx: Tx } | { status: 'cancelled' } | { status: 'pending' } | { status: 'missing' }>;
  unfinished(): Promise<Tx[]>;
  /** 찾아서 끝냈으면 true */
  finish(id: string): Promise<boolean>;
  /** 현재 권리(비소모성) — 1.4.1 모임 복원용 */
  entitlements(): Promise<Tx[]>;
  /** AppStore.sync() — 사용자가 누른 「불러오기」 때만 */
  sync(): Promise<void>;
  addListener(event: 'onTransaction', listener: (tx: Tx) => void): { remove(): void };
};

export const native = requireOptionalNativeModule<NativeStoreKit>('StoreKitBridge');
