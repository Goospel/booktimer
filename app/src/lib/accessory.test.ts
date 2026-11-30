// 탭 바 위 액세서리(앱 UI 개편 U3b — 언어 1.7-17 · 1.10 ④ · REQ-477). 독서 · 공부 견본은 제목 · 시각을 달리 둬 「어느 측정을 읽었나」를 가른다.
import type { BookOption, Dashboard, StudyBook } from '../api/types';
import { accessoryOf } from './accessory';

const READ_AT = '2026-11-19T10:00:00.000Z';
const STUDY_AT = '2026-11-19T11:30:00.000Z';
const book: BookOption = { id: 1, title: '메밀꽃 필 무렵', coverUrl: null, author: '이효석' };
const studyBook: StudyBook = { id: 9, title: '정보처리기사 필기', author: null, coverUrl: null, isbn13: null, totalSeconds: 0 };

function dash(p: Partial<Dashboard> = {}, study: Partial<Dashboard['study']> = {}): Dashboard {
  return {
    todayGoalSeconds: 3600,
    todayReadSeconds: 0,
    hasActiveSession: false,
    activeStartedAt: null,
    activeBookTitle: null,
    activeBook: null,
    readingBooks: [book],
    wantToReadBooks: [],
    recentBookId: null,
    graph: { goalStreak: 0 },
    ...p,
    study: { hasActiveSession: false, activeStartedAt: null, todaySeconds: 0, activeBook: null, recentBookId: null, books: [studyBook], ...study },
  };
}

test('REQ-477 · 액세서리는 측정 중(독서 · 공부)일 때만 · 독서 = 홈 · 공부 = 공부 탭', () => {
  expect(accessoryOf(null)).toBeNull(); // 아직 못 읽음
  expect(accessoryOf(dash())).toBeNull(); // 측정 전
  expect(accessoryOf(dash({ hasActiveSession: true, activeStartedAt: READ_AT, activeBook: book }))).toEqual({
    mode: 'reading',
    label: '읽는 중',
    title: '메밀꽃 필 무렵',
    startedAt: Date.parse(READ_AT),
    href: '/',
  });
  expect(accessoryOf(dash({}, { hasActiveSession: true, activeStartedAt: STUDY_AT, activeBook: studyBook }))).toEqual({
    mode: 'study',
    label: '공부 중',
    title: '정보처리기사 필기',
    startedAt: Date.parse(STUDY_AT),
    href: '/study',
  });
  // 켜짐 표시만 있고 시각이 없는 값은 측정이 아니다(홈 measuring 판정과 같다)
  expect(accessoryOf(dash({ hasActiveSession: true, activeStartedAt: null }))).toBeNull();
  expect(accessoryOf(dash({}, { hasActiveSession: true, activeStartedAt: null }))).toBeNull();
});

test('REQ-477 · 책 없이 재면 제목 null · 서재에 없는 책은 원장 제목 · 6시간 10분 상한 뒤에도 그 상태 그대로(판정은 보이는 대시보드가 한다)', () => {
  expect(accessoryOf(dash({ hasActiveSession: true, activeStartedAt: READ_AT }))?.title).toBeNull();
  expect(accessoryOf(dash({}, { hasActiveSession: true, activeStartedAt: STUDY_AT }))?.title).toBeNull();
  expect(accessoryOf(dash({ hasActiveSession: true, activeStartedAt: READ_AT, activeBookTitle: '원장 제목' }))?.title).toBe('원장 제목');
  const old = '2026-11-18T00:00:00.000Z'; // 하루 넘게 지난 시작 — 액세서리가 따로 끊지 않는다
  expect(accessoryOf(dash({ hasActiveSession: true, activeStartedAt: old }))).toMatchObject({ mode: 'reading', startedAt: Date.parse(old) });
});
