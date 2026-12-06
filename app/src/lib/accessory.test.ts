// 탭 바 위 액세서리(앱 UI 개편 U3b — 언어 1.7-17 · 1.10 ④ · REQ-477). 독서 · 공부 견본은 제목 · 시각을 달리 둬 「어느 측정을 읽었나」를 가른다.
import type { BookOption, Dashboard, StudyBook } from '../api/types';
import { accessoryOf, accessoryRecheckDelay } from './accessory';
import { SESSION_CAP_MS } from './goalProgress';
import { DISPLAY_CAP_MS } from './liveActivity';
import { EMPTY_LEDGER } from './measureLedger';
import { effectiveDashboard } from './visibleDashboard';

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

// 누르면 가는 곳은 mode가 가른다(독서 = 홈 · 공부 = 공부 층 — REQ-566). 공부는 길이 아니라 층이라 href가 없다
test('REQ-477 · REQ-566 · 액세서리는 측정 중일 때만 · 독서 · 공부를 mode가 가른다(href 없음)', () => {
  expect(accessoryOf(null)).toBeNull(); // 아직 못 읽음
  expect(accessoryOf(dash())).toBeNull(); // 측정 전
  expect(accessoryOf(dash({ hasActiveSession: true, activeStartedAt: READ_AT, activeBook: book }))).toEqual({
    mode: 'reading',
    label: '읽는 중',
    title: '메밀꽃 필 무렵',
    startedAt: Date.parse(READ_AT),
  });
  expect(accessoryOf(dash({}, { hasActiveSession: true, activeStartedAt: STUDY_AT, activeBook: studyBook }))).toEqual({
    mode: 'study',
    label: '공부 중',
    title: '정보처리기사 필기',
    startedAt: Date.parse(STUDY_AT),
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

// 리뷰 Minor 3 — 탭 틀은 가게가 알릴 때만 다시 그린다. 앱을 앞에 둔 채 상한을 넘기면 그 순간 다시 판정해야 홈(매초)과 같이 꺼진다
test('accessoryRecheckDelay · 기기 상한(시작 + 6시간) · 서버 상한(시작 + 6시간 10분) 순간에 다시 판정 · 둘 다 지났으면 null — 그 순간 보이는 대시보드가 실제로 꺼진다', () => {
  const at = '2026-11-19T00:00:00.000Z'; // 상한까지 같은 날(자정 굴림과 섞이지 않게)
  const s = Date.parse(at);
  expect(accessoryRecheckDelay(s, s)).toBe(SESSION_CAP_MS);
  expect(accessoryRecheckDelay(s, s + SESSION_CAP_MS - 5)).toBe(5);
  expect(accessoryRecheckDelay(s, s + SESSION_CAP_MS)).toBe(DISPLAY_CAP_MS - SESSION_CAP_MS);
  expect(accessoryRecheckDelay(s, s + DISPLAY_CAP_MS)).toBeNull();

  // 다시 판정하는 순간이 실제 꺼지는 순간이다 — 기기 원장 진행 중은 6시간에(capActive) · 서버 진행 중은 6시간 10분에(REQ-375)
  const b = (p: Partial<Dashboard>) => ({ d: dash(p), at: s, sentAt: s, seq: 1 });
  const device = { active: { mode: 'reading' as const, startedAt: at, bookId: null, bookTitle: null }, done: [] };
  const accAt = (base: ReturnType<typeof b>, ledger: typeof device | typeof EMPTY_LEDGER, now: number) => accessoryOf(effectiveDashboard(base, ledger, now, true).d);
  expect(accAt(b({}), device, s + SESSION_CAP_MS - 1)).not.toBeNull();
  expect(accAt(b({}), device, s + accessoryRecheckDelay(s, s)!)).toBeNull();
  const server = b({ hasActiveSession: true, activeStartedAt: at });
  expect(accAt(server, EMPTY_LEDGER, s + DISPLAY_CAP_MS - 1)).not.toBeNull();
  expect(accAt(server, EMPTY_LEDGER, s + SESSION_CAP_MS + accessoryRecheckDelay(s, s + SESSION_CAP_MS)!)).toBeNull();
});
