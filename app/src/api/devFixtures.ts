// 개발 앱 전용 가짜 데이터 — 개발 앱도 운영 서버에 붙으므로(client.ts BASE_URL) 기기 확인용 글을 서버에 쓰지 않고 앱 안에서만 보인다.
// 켜는 법: Metro를 띄울 때 EXPO_PUBLIC_DUMMY_BLOG=1(개발 모드에서만 듣는다 — 출시 번들은 __DEV__ false라 늘 꺼짐).
import type { BlogPostRow } from './types';

/** 개발 모드이고 스위치가 정확히 '1'일 때만 */
export const dummyBlogOn = (dev: boolean, flag: string | undefined) => dev && flag === '1';

/** 홈 블로그 칸 3줄 — 글쓴이 「더미」 · id 음수(실제 글과 겹치지 않는다) · 둘째 제목은 일부러 길게(줄바꿈 확인) */
export const DUMMY_POSTS: BlogPostRow[] = [
  { id: -1, title: '더미 글 — 수레바퀴 아래서를 다시 읽고', authorName: '더미 글쓴이', publishedAt: '2026-11-30T09:00:00+09:00' },
  { id: -2, title: '더미 글 — 아주 긴 제목이 두 줄로 넘어갈 때 홈 글 목록의 줄과 여백이 어떻게 보이는지 확인하는 글', authorName: '더미 글쓴이', publishedAt: '2026-11-28T21:30:00+09:00' },
  { id: -3, title: '더미 글 — 짧은 제목', authorName: '더미 글쓴이', publishedAt: '2026-11-20T07:15:00+09:00' },
];
