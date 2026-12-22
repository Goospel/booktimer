// 홈 판정(책생글 A2 — F1 §4.1 · §4.6 · REQ-226 · 270 · 273). 목록마다 다른 id · 제목을 둬 「어느 목록을 읽었나」를 가른다.
import type { BlogPostRow, BookOption, Dashboard } from '../api/types';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { BLOG_ON, blogSection, homeBox, homeIntro, writeKeyKind } from './home';
import { SPACE } from './names';
import { noteHref } from './marginSave';

const book = (id: number, title: string, coverUrl: string | null = null): BookOption => ({ id, title, coverUrl, author: null });
const reading = [book(1, '데미안', 'https://img/1')];
const want = [book(2, '싯다르타')];
const finished = [book(3, '수레바퀴 아래서', 'https://img/3')];

function dash(p: Partial<Dashboard> = {}): Dashboard {
  return {
    todayGoalSeconds: 1800,
    todayReadSeconds: 0,
    hasActiveSession: false,
    activeStartedAt: null,
    activeBookTitle: null,
    activeBook: null,
    readingBooks: reading,
    wantToReadBooks: want,
    finishedBooks: finished,
    recentBookId: null,
    graph: { goalStreak: 0 },
    study: { hasActiveSession: false, activeStartedAt: null, todaySeconds: 0, activeBook: null, recentBookId: null, books: [] },
    ...p,
  } as Dashboard;
}

test('REQ-270 · 박스의 책(측정 전) — 최근에 잰 책(다 읽음 · 읽고 싶어요도) · 서재에 없으면 읽는 중 첫 책 · 읽는 중이 없으면 읽고 싶어요 · 그것도 없으면 다 읽음 첫 책 · 세 목록이 다 비면 null(빈 홈)', () => {
  expect(homeBox(dash({ recentBookId: 3 }), false)).toEqual({ bookId: 3, title: '수레바퀴 아래서', author: null, coverUrl: 'https://img/3', cover: true });
  expect(homeBox(dash({ recentBookId: 2 }), false)?.bookId).toBe(2);
  expect(homeBox(dash({ recentBookId: 99 }), false)).toEqual({ bookId: 1, title: '데미안', author: null, coverUrl: 'https://img/1', cover: true });
  expect(homeBox(dash({ readingBooks: [] }), false)?.bookId).toBe(2);
  expect(homeBox(dash({ readingBooks: [], wantToReadBooks: [] }), false)?.bookId).toBe(3);
  expect(homeBox(dash({ readingBooks: [], wantToReadBooks: [], finishedBooks: [], recentBookId: 5 }), false)).toBeNull();
  const old = dash({ readingBooks: [], recentBookId: 3 });
  delete old.finishedBooks; // 옛 꼴(finishedBooks 키 없음)
  expect(homeBox(old, false)?.bookId).toBe(2);
});

test('REQ-270 · 측정 중 박스 — 재는 책(activeBook) · 서재에 없는 책이면 원장 제목만(천 표지 · 책 칸 null) · 책 없이 재면 표지 없이 「읽는 중」', () => {
  const on = { hasActiveSession: true, activeStartedAt: '2026-11-12T10:00:00Z' };
  expect(homeBox(dash({ ...on, activeBook: want[0], activeBookTitle: '싯다르타', recentBookId: 1 }), true)).toEqual({ bookId: 2, title: '싯다르타', author: null, coverUrl: null, cover: true });
  expect(homeBox(dash({ ...on, activeBook: null, activeBookTitle: '지운 책' }), true)).toEqual({ bookId: null, title: '지운 책', author: null, coverUrl: null, cover: true });
  expect(homeBox(dash({ ...on, activeBook: null, activeBookTitle: null, readingBooks: [], wantToReadBooks: [], finishedBooks: [] }), true)).toEqual({ bookId: null, title: '읽는 중', author: null, coverUrl: null, cover: false });
});

test('REQ-270 · homeBox는 책 저자를 싣는다 — 측정 중 재는 책 · 측정 전 그 책 · 원장 제목만이면 null', () => {
  const hesse = { id: 7, title: '데미안', coverUrl: null, author: '헤르만 헤세' };
  const kafka = { id: 8, title: '성', coverUrl: null, author: '프란츠 카프카' };
  const on = { hasActiveSession: true, activeStartedAt: '2026-11-12T10:00:00Z' };
  expect(homeBox(dash({ ...on, activeBook: kafka, activeBookTitle: '성', readingBooks: [hesse], recentBookId: 7 }), true)?.author).toBe('프란츠 카프카'); // 재는 책 — 최근 책이 아니다
  expect(homeBox(dash({ readingBooks: [hesse], recentBookId: 7 }), false)?.author).toBe('헤르만 헤세');
  expect(homeBox(dash({ readingBooks: [hesse, kafka], recentBookId: 8 }), false)?.author).toBe('프란츠 카프카');
  expect(homeBox(dash({ ...on, activeBook: null, activeBookTitle: '지운 책', readingBooks: [hesse] }), true)?.author).toBeNull(); // 원장 제목만
  expect(homeBox(dash({ ...on, activeBook: null, activeBookTitle: null }), true)?.author).toBeNull(); // 책 없이 재기
});

test('REQ-450 · 홈 채움 키 — 박스가 있으면 측정 키 하나(여백에 글쓰기 = 보조) · 빈 홈은 여백에 글쓰기 하나', () => {
  expect(writeKeyKind(true)).toBe('outline');
  expect(writeKeyKind(false)).toBe('ink');
});

test('REQ-226 · 박스 책 없으면 margin/none — 빈 홈 · 책 없이 재는 중 · 서재에 없는 책 → /margin/none, 박스 책 1 → /margin/1', () => {
  const href = (d: Dashboard, measuring: boolean) => noteHref(homeBox(d, measuring)?.bookId ?? null);
  const on = { hasActiveSession: true, activeStartedAt: '2026-11-12T10:00:00Z' };
  expect(href(dash({ readingBooks: [], wantToReadBooks: [], finishedBooks: [] }), false)).toBe('/margin/none');
  expect(href(dash({ ...on }), true)).toBe('/margin/none');
  expect(href(dash({ ...on, activeBookTitle: '지운 책' }), true)).toBe('/margin/none');
  expect(href(dash({ recentBookId: 1 }), false)).toBe('/margin/1');
});

const post = (id: number, title: string, authorName: string, publishedAt: string): BlogPostRow => ({ id, title, authorName, publishedAt });

test('REQ-273 · 3편만 — 넷이 와도 셋 · 줄 = 제목 + 「이름 · 날짜」', () => {
  const s = blogSection([
    post(14, '여름의 데미안', '서윤', new Date(2026, 9, 29, 12).toISOString()),
    post(13, '두 번 읽은 책', '하람', new Date(2026, 9, 28, 9).toISOString()),
    post(12, '느린 독서', '도윤', new Date(2026, 8, 3, 18).toISOString()),
    post(11, '네 번째', '지우', new Date(2026, 8, 1, 18).toISOString()),
  ]);
  expect(s.rows).toEqual([
    { id: 14, title: '여름의 데미안', meta: '서윤 · 10월 29일' },
    { id: 13, title: '두 번 읽은 책', meta: '하람 · 10월 28일' },
    { id: 12, title: '느린 독서', meta: '도윤 · 9월 3일' },
  ]);
  expect(s.empty).toBeNull();
});

test('REQ-273 · 0편이면 「아직 올라온 글이 없어요」 · 못 읽었으면(null) 줄도 빈 문구도 없음', () => {
  expect(blogSection([])).toEqual({ rows: [], empty: '아직 올라온 글이 없어요' });
  expect(blogSection(null)).toEqual({ rows: [], empty: null });
});

test('블로그 화면(app/blog)이 없으면 홈 블로그 칸은 꺼져 있다 — 켜 두면 글 · 「더 보기」가 Unmatched Route로 간다(2026-12-08 첫 제출 전)', () => {
  const routeExists = existsSync(resolve(__dirname, '..', 'app', 'blog'));
  expect(BLOG_ON).toBe(routeExists);
  // 홈이 그 스위치로만 칸을 그린다(스위치를 꺼도 칸이 남는 회귀를 막는다)
  const homeSrc = readFileSync(resolve(__dirname, '..', 'app', '(tabs)', 'index.tsx'), 'utf8');
  expect(homeSrc).toContain('{BLOG_ON ? <Blog posts={posts} /> : null}');
});

test('새 계정 빈 홈 소개 · 블로그 칸이 꺼져 있으면 블로그를 말하지 않는다(2026-12-09 App Store 2.1 반려 뒤 — 없는 기능을 약속하지 않는다)', () => {
  const off = homeIntro(false);
  expect([off.lead, ...off.steps].filter((s) => s.includes(SPACE))).toEqual([]);
  expect(off.steps).toHaveLength(3);
  expect(off.steps.slice(0, 2)).toEqual(['1 읽는 책을 서재에 담아요', '2 남은 문장과 생각을 여백에 적어요']); // 앞 두 단계는 켜짐과 같다
});

test('새 계정 빈 홈 소개 · 블로그 칸을 켜면 원래 문구(REQ-478) 그대로 · 홈은 스위치로 고른다', () => {
  const on = homeIntro(true);
  expect(on.lead).toBe(`마음에 남은 문장과 생각을 여백에 적어 두세요. AI가 질문을 건네고, 다듬은 글은 ${SPACE}에 올려요`);
  expect(on.steps[2]).toBe(`3 다듬은 글을 ${SPACE}에 올려요`);
  const homeSrc = readFileSync(resolve(__dirname, '..', 'app', '(tabs)', 'index.tsx'), 'utf8');
  expect(homeSrc).toContain('homeIntro(BLOG_ON)');
});
