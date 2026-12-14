import { blogSection } from '../lib/home';
import { DUMMY_POSTS, dummyBlogOn } from './devFixtures';

// 홈 스크롤 확인용 가짜 글(개발 앱은 시험 서버에 붙는다 — baseUrl.ts) — 서버에 쓰지 않고 앱 안 가짜 글로만 보인다(D2 · 2026-12-01).
// 켜는 길은 개발 모드 + Metro를 띄울 때 EXPO_PUBLIC_DUMMY_BLOG=1 하나뿐이다.
test('D2 더미 블로그 · 개발 모드이고 스위치가 정확히 1일 때만 켜진다(출시 · 스위치 없음 · 다른 값은 꺼짐)', () => {
  expect(dummyBlogOn(true, '1')).toBe(true);
  expect(dummyBlogOn(false, '1')).toBe(false); // 출시 번들
  expect(dummyBlogOn(true, undefined)).toBe(false); // 스위치 없이 띄운 Metro
  for (const v of ['', '0', 'true', ' 1']) expect(dummyBlogOn(true, v)).toBe(false);
});

test('D2 더미 블로그 · 가짜 글은 3편이고, 실제 사람 · 실제 글로 읽히지 않는다(글쓴이 「더미」 · id 음수) · 긴 제목 하나로 줄바꿈을 본다', () => {
  expect(DUMMY_POSTS).toHaveLength(3);
  for (const p of DUMMY_POSTS) {
    expect(p.authorName).toContain('더미');
    expect(p.id).toBeLessThan(0);
    expect(Number.isNaN(new Date(p.publishedAt).getTime())).toBe(false);
  }
  expect(Math.max(...DUMMY_POSTS.map((p) => p.title.length))).toBeGreaterThanOrEqual(30);
  expect(blogSection(DUMMY_POSTS).rows).toHaveLength(3); // 홈 블로그 칸이 3줄을 그린다
  expect(blogSection(DUMMY_POSTS).empty).toBeNull();
});
