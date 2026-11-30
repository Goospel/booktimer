// 서재 세 단(REQ-121 · 122). 낱말 · 순서는 미니앱 Library.tsx SECTIONS와 같다 — 서버 statusLabel(「완독」 · 「읽고 싶음」)은 쓰지 않는다.
import type { ShelfStatus } from '../api/types';
import { durationLabel } from './format';

export const SECTIONS: readonly { status: ShelfStatus; title: string; empty: string }[] = [
  { status: 'READING', title: '읽는 중', empty: '읽는 중인 책이 없어요' },
  { status: 'FINISHED', title: '다 읽음', empty: '다 읽은 책이 없어요' },
  { status: 'WANT_TO_READ', title: '읽고 싶어요', empty: '읽고 싶은 책이 없어요' },
];

/** 언제나 셋 — 책이 없는 단도 남는다(나타났다 사라지면 아래가 들썩인다). 단 안은 서버 순서 그대로. */
export function shelfSections<T extends { status: ShelfStatus }>(books: T[]) {
  return SECTIONS.map((s) => ({ ...s, books: books.filter((b) => b.status === s.status) }));
}

/** 「3시간 12분 읽음 · 여백 4」 — 0인 조각은 빼고, 둘 다 없으면 undefined. */
export function bookMeta(b: { seconds: number; storyCount: number }): string | undefined {
  const parts = [b.seconds >= 60 ? `${durationLabel(b.seconds)} 읽음` : null, b.storyCount > 0 ? `여백 ${b.storyCount}` : null];
  return parts.filter(Boolean).join(' · ') || undefined;
}

/** 메타를 「 · 」 조각으로(언어 1.11 S4) — 구분점은 NBSP로 앞 조각 끝에 붙어 다음 줄 첫머리로 넘어가지 않는다 */
export function metaChunks(meta: string | undefined): string[] {
  const parts = meta ? meta.split(' · ') : [];
  return parts.map((s, i) => (i < parts.length - 1 ? `${s} ·` : s));
}

type Param = string | string[] | undefined;
const first = (v: Param) => (Array.isArray(v) ? v[0] : v);

/** 서재 → 책 화면 href — 제목 · 표지 주소를 실어 책 머리(줌 도착 표적)가 불러오기 전 첫 프레임부터 제 표지 · 씻김을 그린다(U5b 리뷰 I1) */
export function bookHref(b: { id: number; title: string; coverUrl: string | null }) {
  return { pathname: '/book/[id]' as const, params: { id: String(b.id), title: b.title, ...(b.coverUrl ? { cover: b.coverUrl } : {}) } };
}

/** bookHref가 실은 것 — 다른 길(알림 · 담기 · 깊은 링크)로 와 제목이 없으면 null */
export function bookSeed(p: { title?: Param; cover?: Param }): { title: string; coverUrl: string | null } | null {
  const title = first(p.title);
  return title ? { title, coverUrl: first(p.cover) || null } : null;
}
