// 홈 판정(책생글 A2 — D14 · D15 · F1 §4.1). 화면은 이 결과를 그대로 그린다.
import type { BlogPostRow, Dashboard } from '../api/types';
import { dateLabel } from './format';
import { cachedBook } from './marginSave';
import { SPACE } from './names';

/** 홈 맨 위 박스 — bookId = 「여백에 글쓰기」 · 측정 시작이 쓸 책(null = 책 없는 쪽지 · 책 없이 재기) · cover = 표지 자리를 그린다 */
export interface HomeBox {
  bookId: number | null;
  title: string;
  /** 하우징 저자 줄 — 원장 제목만 · 책 없이 재면 null(언어 1.10 ⑨) */
  author: string | null;
  coverUrl: string | null;
  cover: boolean;
}

/**
 * 측정 중 = 재는 책(서재에 없는 책이면 원장 제목만 — 천 표지 · 쪽지는 책 없는 쪽지로, 책 없이 재면 표지 없이 「읽는 중」).
 * 측정 전 = 최근에 잰 책(세 목록 — 다 읽은 책도 책 화면에서 다시 잰다) → 읽는 중 → 읽고 싶어요 → 다 읽음 첫 책. 책이 하나도 없으면 null = 빈 홈(F1 §7-2).
 */
export function homeBox(d: Dashboard, measuring: boolean): HomeBox | null {
  if (measuring) {
    const a = d.activeBook;
    if (a) return { bookId: a.id, title: a.title, author: a.author, coverUrl: a.coverUrl, cover: true };
    return d.activeBookTitle ? { bookId: null, title: d.activeBookTitle, author: null, coverUrl: null, cover: true } : { bookId: null, title: '읽는 중', author: null, coverUrl: null, cover: false };
  }
  const b = (d.recentBookId === null ? null : cachedBook(d, d.recentBookId)) ?? d.readingBooks[0] ?? d.wantToReadBooks[0] ?? d.finishedBooks?.[0] ?? null;
  return b ? { bookId: b.id, title: b.title, author: b.author, coverUrl: b.coverUrl, cover: true } : null;
}

/** 홈 「여백에 글쓰기」 키(REQ-450 — 채움 키 화면당 하나) — 박스가 있으면 측정 키가 채움이라 보조, 빈 홈이면 채움 */
export const writeKeyKind = (hasBox: boolean): 'ink' | 'outline' => (hasBox ? 'outline' : 'ink');

/** 홈 블로그 칸 스위치 — 블로그 화면(A4 · A3, `app/blog`)이 생길 때 켠다. 그 전에 켜면 글 · 「더 보기」가 Unmatched Route다(2026-12-08 첫 제출 전 끔 — home.test가 라우트 유무와 맞물린다) */
export const BLOG_ON = false;

/** 새 계정 빈 홈 소개(REQ-478) — 블로그 칸이 꺼져 있으면 블로그를 말하지 않는다(2026-12-09 App Store 반려 뒤 — 없는 기능을 약속하지 않는다) */
export function homeIntro(blogOn: boolean): { lead: string; steps: string[] } {
  const steps = ['1 읽는 책을 서재에 담아요', '2 남은 문장과 생각을 여백에 적어요'];
  return blogOn
    ? { lead: `마음에 남은 문장과 생각을 여백에 적어 두세요. AI가 질문을 건네고, 다듬은 글은 ${SPACE}에 올려요`, steps: [...steps, `3 다듬은 글을 ${SPACE}에 올려요`] }
    : { lead: '마음에 남은 문장과 생각을 여백에 적어 두세요. AI가 질문을 건네면, 답은 내가 써요', steps: [...steps, '3 AI가 건넨 질문에 내 생각으로 답해요'] };
}

/** 홈 블로그 칸(D14 · REQ-273 · F1 §4.1-3) — 최신 3편(제목 · 「이름 · 날짜」). 0편이면 빈 문구 · 못 읽었으면(null) 줄도 문구도 없다 — 「더 보기」는 화면이 늘 단다 */
export function blogSection(posts: BlogPostRow[] | null): { rows: { id: number; title: string; meta: string }[]; empty: string | null } {
  if (!posts) return { rows: [], empty: null };
  const rows = posts.slice(0, 3).map((p) => ({ id: p.id, title: p.title, meta: [p.authorName, dateLabel(new Date(p.publishedAt))].filter(Boolean).join(' · ') }));
  return { rows, empty: posts.length === 0 ? '아직 올라온 글이 없어요' : null };
}
