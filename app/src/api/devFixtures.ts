// 개발 앱 전용 가짜 데이터 — 홈 스크롤 확인용 가짜 글(개발 앱은 시험 서버에 붙는다 — baseUrl.ts) · 응원 화면 확인용 가짜 상점. 서버에 쓰지 않고 앱 안에서만 보인다.
// 켜는 법: Metro를 띄울 때 EXPO_PUBLIC_DUMMY_BLOG=1(개발 모드에서만 듣는다 — 출시 번들은 __DEV__ false라 늘 꺼짐).
// 타입만 — 값을 가져오면 client.ts가 이 파일을 거쳐 네이티브 모듈(expo)까지 끌어와 client.base.test의 fetch 모의가 깨진다
import type { Store, TIP_IDS } from '../lib/iap';
import type { BlogPostRow } from './types';

/** 개발 앱 가짜 데이터 스위치 — 블로그 글 · 응원 상품. 개발 모드이고 스위치가 정확히 '1'일 때만 */
export const dummyBlogOn = (dev: boolean, flag: string | undefined) => dev && flag === '1';

/** 홈 블로그 칸 3줄 — 글쓴이 「더미」 · id 음수(실제 글과 겹치지 않는다) · 둘째 제목은 일부러 길게(줄바꿈 확인) */
export const DUMMY_POSTS: BlogPostRow[] = [
  { id: -1, title: '더미 글 — 수레바퀴 아래서를 다시 읽고', authorName: '더미 글쓴이', publishedAt: '2026-11-30T09:00:00+09:00' },
  { id: -2, title: '더미 글 — 아주 긴 제목이 두 줄로 넘어갈 때 홈 글 목록의 줄과 여백이 어떻게 보이는지 확인하는 글', authorName: '더미 글쓴이', publishedAt: '2026-11-28T21:30:00+09:00' },
  { id: -3, title: '더미 글 — 짧은 제목', authorName: '더미 글쓴이', publishedAt: '2026-11-20T07:15:00+09:00' },
];

/** 응원 화면 가짜 상점(.dev 번들은 ASC 레코드가 없어 상품 0 — 설계 §5.6) — 600ms 뒤 늘 성공 · 끝내기 true · 남은 거래 없음 */
const DUMMY_TIPS: { id: (typeof TIP_IDS)[number]; displayPrice: string }[] = [
  { id: 'com.goospel.chaeksaenggeul.tip.small', displayPrice: '₩1,100' },
  { id: 'com.goospel.chaeksaenggeul.tip.medium', displayPrice: '₩3,300' },
  { id: 'com.goospel.chaeksaenggeul.tip.large', displayPrice: '₩5,500' },
];
export const DUMMY_STORE: Store = {
  products: async (ids) => DUMMY_TIPS.filter((x) => ids.includes(x.id)).map((x) => ({ ...x, displayName: x.id })),
  purchase: (id) =>
    new Promise((ok) =>
      setTimeout(() => ok({ status: 'success', tx: { id: `dummy-${Date.now()}`, originalId: 'dummy', productId: id, jws: '', verified: true, revoked: false } }), 600),
    ),
  unfinished: async () => [],
  finish: async () => true,
  onTransaction: () => () => undefined,
};
