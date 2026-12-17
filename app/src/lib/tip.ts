// 개발자 응원하기 — 화면은 이 판정 · 문구를 그대로 그린다(설계 2026-12-16 §5.4). 로그는 찍지 않는다([iap] 로그는 lib/iap.ts만).
// 문구에 금지 낱말(REQ-40 결제 · 응원 REQ-09 — forbidden.test)이 없다. 응원해도 달라지는 기능은 없다(R-10 개정).
import { DUMMY_STORE, dummyBlogOn } from '../api/devFixtures';
import { type BuyResult, defaultStore, settle, type Store, type StoreProduct, TIP_IDS } from './iap';

type TipId = (typeof TIP_IDS)[number];

/** 줄 이름은 우리 소스의 이름이다 — 상점의 displayName은 쓰지 않는다(REQ-01) */
export const TIP_TITLES: Record<TipId, string> = {
  'com.goospel.chaeksaenggeul.tip.small': '작은 응원',
  'com.goospel.chaeksaenggeul.tip.medium': '따뜻한 응원',
  'com.goospel.chaeksaenggeul.tip.large': '큰 응원',
};

export const TIP_ENTRY = '개발자 응원하기'; // 설정 줄 · 머리 제목
export const TIP_LEAD = 'Hootnote는 한 사람이 만들고 있어요. 보내 주신 응원은 AI 질문 비용과 다음 기능을 만드는 데 보태요.';
export const TIP_NOTE = '응원해도 달라지는 기능은 없어요 — 앱은 지금처럼 그대로 쓸 수 있어요.';
export const TIP_REFUND = '환불은 Apple 절차를 따라요.';
export const TIP_THANKS_TITLE = '응원 고마워요';
export const TIP_THANKS_BODY = '덕분에 더 좋은 질문을 만들 힘이 나요.';
export const TIP_WAITING = '보호자 승인을 기다리고 있어요. 승인되면 응원이 전해져요.';
export const TIP_FAILED = '응원을 보내지 못했어요. 잠시 뒤 다시 해 주세요.';
export const TIP_LOAD_FAILED = '지금은 응원을 불러오지 못했어요.';

export type TipRow = { id: TipId; title: string; price: string };

/** TIP_IDS 순서 · 가격은 상점 문자열 그대로 · 모르는 id는 버린다(REQ-01) */
export function tipRows(products: StoreProduct[]): TipRow[] {
  return TIP_IDS.flatMap((id) => {
    const p = products.find((x) => x.id === id);
    return p ? [{ id, title: TIP_TITLES[id], price: p.displayPrice }] : [];
  });
}

/** 설정 「개발자 응원하기」 줄은 응원 상품을 하나 이상 불러왔을 때만(REQ-02) */
export const entryVisible = (products: StoreProduct[]) => tipRows(products).length > 0;

export type TipState = 'idle' | 'busy' | 'thanks' | 'waiting' | 'failed';

/** 구매 결과 → 화면 상태. 성공은 검증과 무관하게 감사(REQ-03). reject는 'error'로 넘긴다 */
export function afterBuy(r: BuyResult | 'error'): TipState {
  if (r === 'error') return 'failed';
  if (r.status === 'success') return 'thanks';
  if (r.status === 'cancelled') return 'idle';
  if (r.status === 'pending') return 'waiting';
  return 'failed';
}

/** 줄을 누른 뒤(§5.4 구매 흐름) — 성공이면 응원 처리기가 거래를 끝낸 뒤 상태를 돌려준다. 던지지 않는다(reject는 'error') */
export async function buyTip(store: Store, id: string): Promise<TipState> {
  let r: BuyResult;
  try {
    r = await store.purchase(id);
  } catch {
    return afterBuy('error');
  }
  if (r.status === 'success') await settle(store, r.tx); // settle은 던지지 않는다(처리기가 던지면 keep)
  return afterBuy(r);
}

/** 응원 세 상품을 묻는다 — 던지면 불러온 것이 없다(입구가 숨는다) */
export async function loadTips(store: Store): Promise<StoreProduct[]> {
  try {
    return await store.products([...TIP_IDS]);
  } catch {
    return [];
  }
}

/** 가짜 상점은 개발 바이너리이고 플래그가 '1'일 때만(REQ-11). 부르는 쪽: pickStore(__DEV__, process.env.EXPO_PUBLIC_DUMMY_BLOG) — Expo가 빌드 때 이 리터럴을 바꿔 넣는다 */
export const pickStore = (dev: boolean, flag: string | undefined): Store => (dummyBlogOn(dev, flag) ? DUMMY_STORE : defaultStore);

/** 설정 입구 · 응원 화면이 함께 쓰는 상점 하나 */
export const tipStore = pickStore(__DEV__, process.env.EXPO_PUBLIC_DUMMY_BLOG);
