// 앱 안 구매의 판단 — 어느 거래를 끝낼지는 여기 처리기 목록(HANDLERS)이 정한다(설계 2026-12-16 §5.3).
// 네이티브(modules/store-kit)는 판단 없이 거래를 넘기고, 여기서 finish(id)를 부를 때만 끝낸다(REQ-07).
// 맡을 처리기가 없거나 처리기가 던지면 끝내지 않는다 — 1.4.0 바이너리가 다른 기기의 모임 거래를 받아도 1.4.1이 이어 받는다(경계 b · REQ-05).
import { native, type NativeStoreKit, type Tx } from '../../modules/store-kit';

export type { Tx };

export const TIP_IDS = ['com.goospel.chaeksaenggeul.tip.small', 'com.goospel.chaeksaenggeul.tip.medium', 'com.goospel.chaeksaenggeul.tip.large'] as const;
export type StoreProduct = { id: string; displayName: string; displayPrice: string };
export type BuyResult = { status: 'success'; tx: Tx } | { status: 'cancelled' | 'pending' | 'unavailable' };
export interface Store {
  products(ids: string[]): Promise<StoreProduct[]>;
  /** 네이티브 'missing'은 'unavailable'로. 연결값은 경계 d — 1.4.1 모임만 넘긴다(응원은 넘기지 않는다) */
  purchase(id: string, opts?: { appAccountToken?: string }): Promise<BuyResult>;
  unfinished(): Promise<Tx[]>;
  finish(id: string): Promise<boolean>;
  /** 돌려준 함수로 듣기를 멈춘다 */
  onTransaction(cb: (tx: Tx) => void): () => void;
}
export type Verdict = 'finish' | 'keep';
export interface Handler {
  owns(productId: string): boolean;
  settle(tx: Tx): Promise<Verdict>;
}

/** 응원 — 열어 줄 것이 없으니 검증 · 환불 표시와 무관하게 끝낸다(REQ-04) */
export const tipHandler: Handler = { owns: (id) => (TIP_IDS as readonly string[]).includes(id), settle: async () => 'finish' };
/** 처리기 목록 한 곳 — 1.4.1 모임 처리기는 여기에 더한다(경계 c · REQ-08) */
export const HANDLERS: Handler[] = [tipHandler];

/** 맡을 처리기가 없거나 처리기 · 끝내기가 던지면 남긴다(경계 b · REQ-05). 같은 거래가 두 길로 와도 두 번째 finish는 false일 뿐이다 */
export async function settle(store: Store, tx: Tx, handlers = HANDLERS): Promise<Verdict> {
  const h = handlers.find((x) => x.owns(tx.productId));
  if (!h) return 'keep';
  try {
    const v = await h.settle(tx);
    if (v === 'finish') await store.finish(tx.id);
    return v;
  } catch {
    return 'keep';
  }
}

/** 남은 거래를 한 번 훑는다 — 못 읽어도 삼킨다(REQ-06). 1.4.1 모임은 로그인 때 다시 부른다 */
export async function drain(store: Store, handlers = HANDLERS): Promise<void> {
  let txs: Tx[];
  try {
    txs = await store.unfinished();
  } catch {
    return;
  }
  for (const tx of txs) await settle(store, tx, handlers);
}

/** 네이티브 어댑터. native가 null(jest · 옛 바이너리)이면 상품 0 · 'unavailable' · false — 던지지 않는다(REQ-07) */
export function storeOf(n: NativeStoreKit | null): Store {
  if (!n) {
    return {
      products: async () => [],
      purchase: async () => ({ status: 'unavailable' }),
      unfinished: async () => [],
      finish: async () => false,
      onTransaction: () => () => undefined,
    };
  }
  return {
    products: async (ids) => {
      const r = await n.products(ids);
      if (__DEV__) console.log(`[iap] products ${r.length}`); // 개발 앱 Metro 판정(U-558) — 네이티브가 돌려준 수
      return r.map(({ id, displayName, displayPrice }) => ({ id, displayName, displayPrice }));
    },
    purchase: async (id, opts) => {
      // 늘 두 인자 — 뒤쪽 인자 생략 동작에 기대지 않는다(REQ-23)
      const r = await n.purchase(id, opts?.appAccountToken ?? null);
      return r.status === 'missing' ? { status: 'unavailable' } : r;
    },
    unfinished: () => n.unfinished(),
    finish: (id) => n.finish(id),
    onTransaction: (cb) => {
      const sub = n.addListener('onTransaction', cb);
      return () => sub.remove();
    },
  };
}

export const defaultStore: Store = storeOf(native);

/** 갱신 이벤트 구독 + drain. _layout이 로그인과 무관하게 한 번 부른다(REQ-06) */
export function startIap(store = defaultStore, handlers = HANDLERS): () => void {
  if (__DEV__) console.log(`[iap] native ${native ? 'yes' : 'no'}`); // 개발 앱 Metro 판정(U-545)
  const off = store.onTransaction((tx) => void settle(store, tx, handlers));
  void drain(store, handlers);
  return off;
}
