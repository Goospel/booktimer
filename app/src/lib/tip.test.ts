import { DUMMY_STORE } from '../api/devFixtures';
import { defaultStore, type Store, type StoreProduct, TIP_IDS, type Tx } from './iap';
import { afterBuy, buyTip, entryVisible, loadTips, pickStore, tipRows } from './tip';

// 응원 화면의 판정 — 화면은 이 결과를 그대로 그린다(설계 2026-12-16 §5.4).

const p = (id: string, displayPrice: string, displayName = 'Apple 이름'): StoreProduct => ({ id, displayName, displayPrice });
const okTx: Tx = { id: '1', originalId: '1', productId: TIP_IDS[0], jws: 'jws', verified: true, revoked: false };

describe('1.4.0 응원 (설계 2026-12-16)', () => {
  test('REQ-01 · 상품은 TIP_IDS 순서 · 우리 이름 · 상점 가격 문자열 그대로 — 모르는 상품은 버린다', () => {
    // 상점이 거꾸로 · 모르는 상품을 섞어 줘도 small · medium · large 순서, 이름은 상점 이름이 아니라 우리 이름
    const rows = tipRows([p(TIP_IDS[2], '₩5,500'), p('com.goospel.chaeksaenggeul.moim.c1', '₩9,900'), p(TIP_IDS[0], '₩1,100'), p(TIP_IDS[1], '$2.99')]);
    expect(rows).toEqual([
      { id: TIP_IDS[0], title: '작은 응원', price: '₩1,100' },
      { id: TIP_IDS[1], title: '따뜻한 응원', price: '$2.99' },
      { id: TIP_IDS[2], title: '큰 응원', price: '₩5,500' },
    ]);
    // 빠진 상품은 줄도 빠진다(상점이 하나만 줌)
    expect(tipRows([p(TIP_IDS[1], '₩3,300')])).toEqual([{ id: TIP_IDS[1], title: '따뜻한 응원', price: '₩3,300' }]);
  });

  test('REQ-02 · 응원 상품이 하나도 없으면 입구를 숨긴다 · 하나라도 있으면 보인다 · 모르는 상품만 있으면 숨긴다', async () => {
    expect(entryVisible([])).toBe(false);
    expect(entryVisible([p(TIP_IDS[2], '₩5,500')])).toBe(true);
    expect(entryVisible([p('com.goospel.chaeksaenggeul.moim.c1', '₩9,900')])).toBe(false);
    // 상점이 던지면 불러온 것이 없다 — 입구가 숨는다(던짐이 화면까지 오지 않는다)
    const broken: Store = { ...DUMMY_STORE, products: async () => Promise.reject(new Error('store down')) };
    expect(entryVisible(await loadTips(broken))).toBe(false);
    // 응원 세 id를 묻는다
    const asked: string[][] = [];
    await loadTips({ ...DUMMY_STORE, products: async (ids) => (asked.push(ids), []) });
    expect(asked).toEqual([[...TIP_IDS]]);
  });

  test('REQ-03 · 구매 결과 → 화면 상태: 성공(검증 무관) thanks · 취소 idle · 대기 waiting · unavailable · 오류 failed', () => {
    expect(afterBuy({ status: 'success', tx: okTx })).toBe('thanks');
    expect(afterBuy({ status: 'success', tx: { ...okTx, verified: false } })).toBe('thanks');
    expect(afterBuy({ status: 'cancelled' })).toBe('idle');
    expect(afterBuy({ status: 'pending' })).toBe('waiting');
    expect(afterBuy({ status: 'unavailable' })).toBe('failed');
    expect(afterBuy('error')).toBe('failed');
  });

  test('REQ-03 · 줄을 누른 뒤 — 성공이면 응원 거래를 끝내고 감사 · 취소 idle · 대기는 끝내지 않고 waiting · 상점이 던지면 failed', async () => {
    const finished: string[] = [];
    const buyWith = (purchase: Store['purchase']): Store => ({ ...DUMMY_STORE, purchase, finish: async (id) => (finished.push(id), true) });
    expect(await buyTip(buyWith(async () => ({ status: 'success', tx: { ...okTx, id: 't1', verified: false } })), TIP_IDS[0])).toBe('thanks');
    expect(finished).toEqual(['t1']); // 응원 처리기가 끝낸다(검증 무관 — REQ-04)
    expect(await buyTip(buyWith(async () => ({ status: 'cancelled' })), TIP_IDS[0])).toBe('idle');
    expect(await buyTip(buyWith(async () => ({ status: 'pending' })), TIP_IDS[0])).toBe('waiting');
    expect(await buyTip(buyWith(async () => ({ status: 'unavailable' })), TIP_IDS[0])).toBe('failed');
    expect(await buyTip(buyWith(async () => Promise.reject(new Error('store down'))), TIP_IDS[0])).toBe('failed');
    expect(finished).toEqual(['t1']); // 성공 말고는 끝낼 거래가 없다
    // 누른 줄의 id로 산다
    const asked: string[] = [];
    await buyTip(buyWith(async (id) => (asked.push(id), { status: 'cancelled' })), TIP_IDS[2]);
    expect(asked).toEqual([TIP_IDS[2]]);
  });

  test("REQ-11 · 가짜 상점은 개발 바이너리이고 플래그가 '1'일 때만", async () => {
    expect(pickStore(true, '1')).toBe(DUMMY_STORE);
    expect(pickStore(false, '1')).toBe(defaultStore); // 출시 빌드
    expect(pickStore(true, undefined)).toBe(defaultStore);
    expect(pickStore(true, 'true')).toBe(defaultStore);
    // 가짜 상점은 응원 세 줄을 다 준다
    expect(tipRows(await loadTips(DUMMY_STORE)).map((r) => r.price)).toEqual(['₩1,100', '₩3,300', '₩5,500']);
  });
});
