import type { NativeStoreKit } from '../../modules/store-kit';
import { drain, type Handler, HANDLERS, settle, startIap, type Store, storeOf, TIP_IDS, type Tx } from './iap';

// 앱 안 구매 모듈 — 판단은 lib/iap.ts의 처리기 목록이 한다(설계 2026-12-16 §5.3). 네이티브는 끝내지 않고 JS가 finish(id)를 부를 때만 끝낸다.

let seq = 0;
const tx = (productId: string, extra: Partial<Tx> = {}): Tx => ({
  id: String(++seq),
  originalId: '1',
  productId,
  jws: 'jws',
  verified: true,
  revoked: false,
  ...extra,
});

/** 가짜 상점 — finish 호출 · 듣기 해제를 기록한다 */
function fakeStore(unfinished: Tx[] | Error = []) {
  const finished: string[] = [];
  let listener: ((t: Tx) => void) | null = null;
  const store: Store = {
    products: async () => [],
    purchase: async () => ({ status: 'cancelled' }),
    unfinished: async () => {
      if (unfinished instanceof Error) throw unfinished;
      return unfinished;
    },
    finish: async (id) => {
      finished.push(id);
      return true;
    },
    onTransaction: (cb) => {
      listener = cb;
      return () => {
        listener = null;
      };
    },
  };
  return { store, finished, emit: (t: Tx) => listener?.(t), listening: () => listener !== null };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const MOIM = 'com.goospel.chaeksaenggeul.moim.c1';

describe('1.4.0 응원 (설계 2026-12-16)', () => {
  // 제품 ID는 한 번 쓰면 지워도 다시 못 쓴다(설계 §5.1) — ASC에 만드는 문자열과 한 글자도 다르면 상품을 못 불러온다
  test('REQ-01 · 응원 상품 id는 ASC 제품 ID 세 문자열 그대로 · small · medium · large 순서', () => {
    expect(TIP_IDS).toEqual(['com.goospel.chaeksaenggeul.tip.small', 'com.goospel.chaeksaenggeul.tip.medium', 'com.goospel.chaeksaenggeul.tip.large']);
  });

  test('REQ-04 · 응원 거래는 구매 결과 · 갱신 · 남은 거래 어디서 와도 끝낸다', async () => {
    const fromBuy = tx(TIP_IDS[0]);
    const fromUpdate = tx(TIP_IDS[1]);
    const fromDrain = tx(TIP_IDS[2]);
    const f = fakeStore([fromDrain]);
    // 구매 결과 — 화면이 settle을 부른다
    expect(await settle(f.store, fromBuy)).toBe('finish');
    // 갱신 이벤트 · 남은 거래 — startIap가 듣고 훑는다
    const off = startIap(f.store);
    f.emit(fromUpdate);
    await flush();
    off();
    expect([...f.finished].sort()).toEqual([fromBuy.id, fromUpdate.id, fromDrain.id].sort());
  });

  test('REQ-04 · 검증 실패 · 환불 표시가 있어도 응원 거래는 끝낸다', async () => {
    const f = fakeStore();
    const bad = tx(TIP_IDS[0], { verified: false });
    const refunded = tx(TIP_IDS[1], { revoked: true });
    expect(await settle(f.store, bad)).toBe('finish');
    expect(await settle(f.store, refunded)).toBe('finish');
    expect(f.finished).toEqual([bad.id, refunded.id]);
  });

  test('REQ-05 · 모르는 상품의 거래는 끝내지 않는다', async () => {
    const f = fakeStore();
    expect(await settle(f.store, tx(MOIM))).toBe('keep');
    expect(await settle(f.store, tx('com.goospel.chaeksaenggeul.tip.small.x'))).toBe('keep'); // 접두가 같아도 목록에 없으면 모른다
    expect(f.finished).toEqual([]);
  });

  test('REQ-05 · 처리기가 던지면 거래를 남긴다', async () => {
    const f = fakeStore();
    const throwing: Handler = {
      owns: (id) => id === MOIM,
      settle: async () => {
        throw new Error('server down');
      },
    };
    expect(await settle(f.store, tx(MOIM), [throwing])).toBe('keep');
    expect(f.finished).toEqual([]);
  });

  test('REQ-06 · drain은 남은 거래마다 처리하고 끝낸 것만 finish를 부른다', async () => {
    const tip = tx(TIP_IDS[0]);
    const f = fakeStore([tx(MOIM), tip, tx('x.unknown')]);
    await drain(f.store);
    expect(f.finished).toEqual([tip.id]);
  });

  test('REQ-06 · startIap는 갱신을 듣고 곧바로 drain한다 — 해제하면 듣기를 멈춘다', async () => {
    const left = tx(TIP_IDS[2]);
    const f = fakeStore([left]);
    const off = startIap(f.store);
    expect(f.listening()).toBe(true);
    await flush();
    expect(f.finished).toEqual([left.id]); // 켜자마자 남은 거래를 훑었다
    off();
    expect(f.listening()).toBe(false);
    f.emit(tx(TIP_IDS[0]));
    await flush();
    expect(f.finished).toEqual([left.id]);
  });

  test('REQ-06 · 남은 거래를 못 읽어도(던짐) drain은 던지지 않는다', async () => {
    const f = fakeStore(new Error('storekit'));
    await expect(drain(f.store)).resolves.toBeUndefined();
    expect(f.finished).toEqual([]);
  });

  test('REQ-06 · storeOf는 네이티브 갱신 이벤트를 onTransaction으로 넘기고 해제하면 떼어 낸다', () => {
    const removed: string[] = [];
    let fire: ((t: Tx) => void) | null = null;
    const native = {
      addListener: (event: string, cb: (t: Tx) => void) => {
        fire = cb;
        return { remove: () => removed.push(event) };
      },
    } as unknown as NativeStoreKit;
    const got: Tx[] = [];
    const off = storeOf(native).onTransaction((t) => got.push(t));
    const t = tx(TIP_IDS[0]);
    fire!(t);
    off();
    expect(got).toEqual([t]);
    expect(removed).toEqual(['onTransaction']);
  });

  test('REQ-07 · 네이티브가 없으면 상품 0 · 구매 unavailable · 끝내기 false — 던지지 않는다', async () => {
    const s = storeOf(null);
    expect(await s.products([...TIP_IDS])).toEqual([]);
    expect(await s.purchase(TIP_IDS[0])).toEqual({ status: 'unavailable' });
    expect(await s.unfinished()).toEqual([]);
    expect(await s.finish('1')).toBe(false);
    expect(() => s.onTransaction(() => undefined)()).not.toThrow();
  });

  test('REQ-08 · 처리기를 더하면 그 상품은 그 처리기 판정대로 — keep이면 끝내지 않는다', async () => {
    const verdicts: Record<string, 'finish' | 'keep'> = { [MOIM]: 'keep', 'com.goospel.chaeksaenggeul.moim.c2': 'finish' };
    const moim: Handler = { owns: (id) => id.startsWith('com.goospel.chaeksaenggeul.moim.'), settle: async (t) => verdicts[t.productId] };
    const kept = tx(MOIM);
    const done = tx('com.goospel.chaeksaenggeul.moim.c2');
    const tip = tx(TIP_IDS[0]);
    const f = fakeStore([kept, done, tip]);
    await drain(f.store, [...HANDLERS, moim]);
    expect(f.finished).toEqual([done.id, tip.id]);
  });

  test('REQ-23 · 연결값을 넘기면 네이티브 구매에 그대로 간다 — 안 넘기면 null', async () => {
    const calls: [string, string | null][] = [];
    const native = {
      purchase: async (id: string, token: string | null) => {
        calls.push([id, token]);
        return { status: 'missing' as const };
      },
    } as unknown as NativeStoreKit;
    const s = storeOf(native);
    const link = '00000000-0000-4000-8000-000000000001'; // 가짜 UUID — 서버가 주는 연결값 자리
    expect(await s.purchase(MOIM, { appAccountToken: link })).toEqual({ status: 'unavailable' }); // 네이티브 'missing'은 'unavailable'
    await s.purchase(TIP_IDS[0]);
    expect(calls).toEqual([[MOIM, link], [TIP_IDS[0], null]]);
  });
});
