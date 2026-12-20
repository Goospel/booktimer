// PiP 창 값 · 판정 순수 함수(설계 2026-12-20 §5.2 · T3). 네이티브는 판정하지 않는다 — 규칙은 전부 여기 있고 OTA로 바뀐다.
import type { Dashboard } from '../api/types';
import { goalProgress, nextMidnightOf, SESSION_CAP_MS } from './goalProgress';
import {
  PIP_POLICY,
  PIP_SIGNALS,
  pipDropReason,
  pipFrame,
  pipOptions,
  pipOrder,
  pipResyncAt,
  pipRestore,
  pipSeconds,
  pipToggle,
  restoreNav,
} from './pip';

const at = (h: number, m = 0, s = 0) => new Date(2026, 11, 21, h, m, s).getTime();
const H = 60 * 60 * 1000;
const NOW = at(21, 30);
const midnight = nextMidnightOf(NOW);
const todayStart = midnight - 24 * H;

function dash(p: { reading?: string | null; study?: string | null; read?: number; goal?: number; title?: string | null } = {}): Dashboard {
  const reading = p.reading ?? null;
  const study = p.study ?? null;
  return {
    todayGoalSeconds: p.goal ?? 0,
    todayReadSeconds: p.read ?? 0,
    hasActiveSession: reading !== null,
    activeStartedAt: reading,
    activeBookTitle: reading !== null ? (p.title === undefined ? '데미안' : p.title) : null,
    activeBook: reading !== null && p.title !== null ? { id: 7, title: p.title ?? '데미안' } : null,
    readingBooks: [],
    wantToReadBooks: [],
    recentBookId: null,
    graph: {},
    study: {
      hasActiveSession: study !== null,
      activeStartedAt: study,
      todaySeconds: 0,
      activeBook: study !== null ? { id: 9, title: '선형대수학', author: null, coverUrl: null, isbn13: null, totalSeconds: 0 } : null,
      recentBookId: null,
      books: [],
    },
  } as unknown as Dashboard;
}
const iso = (t: number) => new Date(t).toISOString();

describe('경계 · 오류', () => {
  test('PiP REQ-02 · 아무것도 재지 않고 앞 창도 없으면 null', () => {
    expect(pipFrame(dash(), NOW, null)).toBeNull();
  });

  test('PiP REQ-17 · 시작 시각을 못 읽으면 그 모드는 재지 않는 것으로 본다', () => {
    expect(pipFrame(dash({ reading: 'not-a-date' }), NOW, null)).toBeNull();
    // 독서가 깨졌으면 공부가 보인다(「NaN」 시계가 아니라)
    const f = pipFrame(dash({ reading: 'garbage', study: iso(at(21)) }), NOW, null)!;
    expect([f.mode, Number.isFinite(f.originMs)]).toEqual(['study', true]);
  });

  test('PiP REQ-13 · 10초 넘게 늦은 누름은 버리고 10초 정각은 받는다', () => {
    const f = pipFrame(dash({ reading: iso(at(21)) }), NOW, null);
    expect(pipToggle(f, false, NOW, NOW + 10_000)).toBe('stop');
    expect(pipToggle(f, false, NOW, NOW + 10_001)).toBeNull();
  });

  test('PiP REQ-05 · 흐르는 창의 ‖ = stop · 멈춘 창의 ▶ = start · 같은 상태 누름 · 창 없음 = null', () => {
    const running = pipFrame(dash({ reading: iso(at(21)) }), NOW, null)!;
    const stopped = pipFrame(dash(), NOW, running)!;
    expect(pipToggle(running, false, NOW, NOW)).toBe('stop');
    expect(pipToggle(stopped, true, NOW, NOW)).toBe('start');
    expect(pipToggle(running, true, NOW, NOW)).toBeNull();
    expect(pipToggle(stopped, false, NOW, NOW)).toBeNull();
    expect(pipToggle(null, true, NOW, NOW)).toBeNull();
  });

  test('PiP REQ-12 · 누른 시각 앞 1초 ~ 뒤 1.5초 안에 취소 신호가 찍혔으면 그 신호 이름(양 끝 포함) · 창 밖이면 null', () => {
    const t = NOW;
    expect(pipDropReason(t, { 'will-stop': t - 1000 }, PIP_POLICY)).toBe('will-stop');
    expect(pipDropReason(t, { 'protected-off': t + 1500 }, PIP_POLICY)).toBe('protected-off');
    expect(pipDropReason(t, { 'will-stop': t - 1001 }, PIP_POLICY)).toBeNull();
    expect(pipDropReason(t, { stopped: t + 1501 }, PIP_POLICY)).toBeNull();
    // 취소 목록에 없는 신호는 창 안이어도 받는다
    expect(pipDropReason(t, { 'set-playing-off': t, background: t }, PIP_POLICY)).toBeNull();
    // 목록 순서대로 첫 이름
    expect(pipDropReason(t, { stopped: t, 'will-stop': t }, PIP_POLICY)).toBe('will-stop');
  });

  test('PiP REQ-12 · 끼어들기가 누르기 전에 시작돼 아직 안 끝났으면 interrupted · 누르기 전에 끝났으면 null', () => {
    const t = NOW;
    expect(pipDropReason(t, { 'interrupt-began': t - 60_000 }, PIP_POLICY)).toBe('interrupted');
    expect(pipDropReason(t, { 'interrupt-began': t - 60_000, 'interrupt-ended': t - 30_000 }, PIP_POLICY)).toBeNull();
    // 끝난 뒤 또 시작했다(마지막 값끼리 비교)
    expect(pipDropReason(t, { 'interrupt-began': t - 10_000, 'interrupt-ended': t - 30_000 }, PIP_POLICY)).toBe('interrupted');
    // 누른 뒤에 끝난 끼어들기 — 누를 때는 끼어들기 중이었다
    expect(pipDropReason(t, { 'interrupt-began': t - 5000, 'interrupt-ended': t + 500 }, PIP_POLICY)).toBe('interrupted');
  });

  test('PiP REQ-12 · 끝 신호 없는 끼어들기는 그 뒤 앱이 앞에 왔거나(foreground · active · started) 2분이 지나면 풀린다 · 그 전엔 여전히 버린다', () => {
    const t = NOW;
    // 3시간 전 began 뒤 foreground · active · started가 와도 받는다(리뷰 프로브 그대로)
    expect(pipDropReason(t, { 'interrupt-began': t - 3 * H, foreground: t - 2 * H, active: t - 2 * H, started: t - 60_000 }, PIP_POLICY)).toBeNull();
    // 2분 안이라도 그 뒤 하나만 찍혀도 풀린다
    for (const s of ['foreground', 'active', 'started'] as const) expect(pipDropReason(t, { 'interrupt-began': t - 60_000, [s]: t - 30_000 }, PIP_POLICY)).toBeNull();
    // began 앞에 찍힌 신호는 풀지 않는다
    expect(pipDropReason(t, { 'interrupt-began': t - 60_000, started: t - 90_000, active: t - 90_000 }, PIP_POLICY)).toBe('interrupted');
    // 2분 넘게 지나면 받는다 · 2분 정각은 버린다
    expect(pipDropReason(t, { 'interrupt-began': t - 120_001 }, PIP_POLICY)).toBeNull();
    expect(pipDropReason(t, { 'interrupt-began': t - 120_000 }, PIP_POLICY)).toBe('interrupted');
    // began 직후(끝 없음)는 여전히 버린다
    expect(pipDropReason(t, { 'interrupt-began': t - 200 }, PIP_POLICY)).toBe('interrupted');
    expect(PIP_POLICY.intMs).toBe(120_000);
  });

  test('PiP REQ-12 · 기본 버림 목록의 이름은 모두 네이티브 신호 표에 있다(오타면 그 신호가 조용히 판정에서 빠진다)', () => {
    expect(PIP_POLICY.cancel.filter((s) => !(PIP_SIGNALS as readonly string[]).includes(s))).toEqual([]);
    expect(PIP_POLICY.cancel.length).toBeGreaterThan(0);
  });

  test('PiP REQ-14 · 자정을 넘겨 읽으면 cap = 다음 자정이고 다시 맞추기 = 자정 + 1초', () => {
    const f = pipFrame(dash({ reading: iso(at(22)) }), NOW, null)!;
    expect(f.capMs).toBe(midnight);
    expect(pipResyncAt(f, NOW)).toBe(midnight + 1000);
    expect(pipSeconds(f, midnight + 5000)).toBe(pipSeconds(f, midnight)); // 자정에서 멈춘다
  });

  test('PiP REQ-14 · 상한이 이미 지난 흐르는 창은 다시 맞추기 null(되풀이 0) · 멈춘 창은 다음 자정 + 1초', () => {
    // 웹에서 시작해 6시간을 넘겨 서버에 아직 열린 측정
    const f = pipFrame(dash({ reading: iso(at(13)) }), NOW, null)!;
    expect(f.capMs).toBe(at(19));
    expect(pipResyncAt(f, NOW)).toBeNull();
    expect(pipResyncAt(f, at(19) - 1000)).toBe(at(19) + 1000);
    const stopped = pipFrame(dash(), NOW, f)!;
    expect(pipResyncAt(stopped, NOW)).toBe(midnight + 1000);
  });

  test('PiP REQ-10 · 앱이 이미 앞(active)일 때 온 돌아가기는 주소 null', () => {
    const f = pipFrame(dash({ reading: iso(at(21)) }), NOW, null);
    expect(pipRestore(f, { appState: 'active', at: NOW })).toBeNull();
    expect(pipRestore(null, { appState: 'background', at: NOW })).toBeNull();
  });

  test('PiP REQ-07 · 맨 위가 여백 화면이면 replace · 아니면 push · 주소가 없으면 null', () => {
    expect(restoreNav('/margin/7', '/margin/7')).toEqual({ method: 'replace', href: '/margin/7' });
    expect(restoreNav('/margin/7', '/margin/none')).toEqual({ method: 'replace', href: '/margin/7' });
    expect(restoreNav('/margin/7', '/')).toEqual({ method: 'push', href: '/margin/7' });
    expect(restoreNav('/margin/7', '/book/7')).toEqual({ method: 'push', href: '/margin/7' });
    expect(restoreNav(null, '/margin/7')).toBeNull();
  });

  test('PiP REQ-07 · 돌아가기 로그의 순서는 마지막 background 뒤 신호를 시각 순으로 잇는다', () => {
    const marks = { background: 100, started: 300, 'will-start': 200, resign: 50, restore: 300, 'will-stop': 400 };
    expect(pipOrder(marks, 100)).toBe('background,will-start,restore,started,will-stop');
    expect(pipOrder({}, 0)).toBe('');
  });

  test('PiP REQ-15 · 실험 설정은 개발에서만 읽고 모르는 키 · 깨진 값 · 표에 없는 신호는 버리며 size · alpha · defer · pre는 범위로 자른다', () => {
    const base = pipOptions(undefined, true);
    expect(base.native).toEqual({ back: true, size: 40, alpha: 1, mix: true, silent: false, linear: true, live: true, tb: true, prohibit: false });
    expect(base.policy).toEqual(PIP_POLICY);
    // 운영(개발 아님)은 값이 있어도 기본값
    expect(pipOptions('back=0,silent=1,defer=3000', false)).toEqual(base);
    const o = pipOptions('back=0,size=900,alpha=-2,silent=1,defer=99999,pre=-5,int=99999999,cancel=will-stop+no-such+restore,wat=1,mix=yes,tb=0', true);
    expect(o.native).toEqual({ ...base.native, back: false, size: 200, alpha: 0, silent: true, tb: false });
    expect(o.policy).toEqual({ deferMs: 15000, preMs: 0, intMs: 3_600_000, cancel: ['will-stop', 'restore'] });
    expect(pipOptions('int=5000', true).policy.intMs).toBe(5000);
    expect(pipOptions('size=abc,alpha=,defer=1e3', true)).toEqual(base);
    expect(pipOptions('cancel=', true).policy.cancel).toEqual([]); // 일부러 비움 = 아무것도 버리지 않는다
    expect(pipOptions('cancel=nope', true).policy.cancel).toEqual(PIP_POLICY.cancel); // 전부 모르는 이름이면 깨진 값
  });
});

describe('성공', () => {
  test('PiP REQ-03 · 독서 측정 중이면 base = 끝난 몫 · origin = max(시작, 오늘 0시) · cap = min(시작 + 6시간, 자정) · 「읽는 중 · 오늘」 + 「목표 1시간」(시안 12-21 — 상태 글과 목표 글을 나눈다)', () => {
    const start = at(21);
    const f = pipFrame(dash({ reading: iso(start), read: 600, goal: 3600 }), NOW, null)!;
    expect(f).toEqual({
      mode: 'reading',
      bookId: 7,
      bookTitle: '데미안',
      title: '데미안',
      footer: '읽는 중 · 오늘',
      goalLabel: '목표 1시간',
      running: true,
      baseSeconds: 600,
      originMs: start,
      capMs: midnight,
      goalSeconds: 3600,
    });
    // 어제 시작한 측정 — 오늘 몫은 0시부터
    const y = pipFrame(dash({ reading: iso(todayStart - 30 * 60 * 1000) }), at(1), null)!;
    expect([y.originMs, y.capMs]).toEqual([todayStart, todayStart - 30 * 60 * 1000 + SESSION_CAP_MS]);
  });

  test('PiP REQ-03 · 목표 없음이면 goal 0 · 「읽는 중 · 오늘」', () => {
    const f = pipFrame(dash({ reading: iso(at(21)), title: null }), NOW, null)!;
    expect([f.goalSeconds, f.footer, f.goalLabel, f.title, f.bookId, f.bookTitle]).toEqual([0, '읽는 중 · 오늘', '', '', null, null]);
  });

  test('PiP REQ-03 · 목표를 채웠으면(창 시계 ≥ 목표 — 정각 포함) 「목표 30분 채움」 · 1초 모자라면 「목표 30분」', () => {
    const start = at(21);
    // 지금(21:30) 창 시계 = 600 + 1800 = 2400초
    expect(pipFrame(dash({ reading: iso(start), read: 600, goal: 2400 }), NOW, null)!.goalLabel).toBe('목표 40분 채움');
    expect(pipFrame(dash({ reading: iso(start), read: 600, goal: 2401 }), NOW, null)!.goalLabel).toBe('목표 40분');
    expect(pipFrame(dash({ reading: iso(start), read: 3600, goal: 1800 }), NOW, null)!.goalLabel).toBe('목표 30분 채움');
  });

  test('PiP REQ-14 · 흐르는 창은 목표를 채우는 그 순간에도 다시 맞춘다(「채움」으로 바꾸게) · 이미 채웠거나 목표 없으면 상한 기준 그대로', () => {
    const f = pipFrame(dash({ reading: iso(at(21)), read: 600, goal: 3600 }), NOW, null)!;
    const goalAt = at(21) + (3600 - 600) * 1000; // 21:50
    expect(pipResyncAt(f, NOW)).toBe(goalAt);
    expect(pipFrame(dash({ reading: iso(at(21)), read: 600, goal: 3600 }), goalAt, null)!.goalLabel).toBe('목표 1시간 채움');
    expect(pipResyncAt(f, goalAt)).toBe(midnight + 1000); // 채운 뒤엔 상한
    expect(pipResyncAt(pipFrame(dash({ reading: iso(at(21)), read: 600 }), NOW, null)!, NOW)).toBe(midnight + 1000);
    // 상한보다 늦게 채울 목표면 상한이 먼저
    const late = pipFrame(dash({ reading: iso(at(21)), read: 0, goal: 10 * 3600 }), NOW, null)!;
    expect(pipResyncAt(late, NOW)).toBe(midnight + 1000);
  });

  test('PiP REQ-03 · pipSeconds는 goalProgress의 todaySeconds와 같은 값이다(같은 입력 · 여러 시각)', () => {
    for (const startedAt of [at(21), at(17, 12, 30), todayStart - 2 * H, at(23, 59, 59)]) {
      const d = dash({ reading: iso(startedAt), read: 1234, goal: 1800 });
      for (const t of [startedAt + 999, startedAt + 61_500, at(23, 59, 58), Math.min(startedAt + SESSION_CAP_MS + 5000, midnight - 1)]) {
        if (t < startedAt || t >= midnight) continue;
        const f = pipFrame(d, t, null)!;
        const g = goalProgress({ todayRead: 1234, goal: 1800, activeStartedAt: startedAt, now: t, nextMidnight: nextMidnightOf(t), goalStreak: 0 });
        expect([startedAt, t, pipSeconds(f, t)]).toEqual([startedAt, t, g.todaySeconds]);
      }
    }
  });

  test('PiP REQ-04 · 공부 측정 중이면 제목 없이 base 0 · origin 시작 · cap 시작 + 6시간 · goal 0 · 「공부 중」', () => {
    const start = at(20);
    expect(pipFrame(dash({ study: iso(start), read: 999, goal: 3600 }), NOW, null)).toEqual({
      mode: 'study',
      bookId: 9,
      bookTitle: '선형대수학',
      title: '',
      footer: '공부 중',
      goalLabel: '',
      running: true,
      baseSeconds: 0,
      originMs: start,
      capMs: start + SESSION_CAP_MS,
      goalSeconds: 0,
    });
  });

  test('PiP REQ-04 · 자정을 넘긴 공부는 이번 공부 시간 전체를 센다(독서처럼 오늘 0시에서 자르지 않는다)', () => {
    const start = at(23, 30);
    const after = new Date(2026, 11, 22, 0, 10).getTime();
    const f = pipFrame(dash({ study: iso(start) }), after, null)!;
    expect(pipSeconds(f, after)).toBe(40 * 60);
  });

  test('PiP REQ-05 · 멈춘 뒤엔 앞 창의 모드 · 책을 잇고 독서는 오늘 몫을, 공부는 마지막 이번 공부 시간을 굳힌다(상한에 닿은 공부는 6시간 · 멈춘 창을 다시 맞춰도 같은 값)', () => {
    const r = pipFrame(dash({ reading: iso(at(21)), goal: 3600 }), NOW, null)!;
    expect(pipFrame(dash({ read: 1800, goal: 3600 }), NOW + 1000, r)).toEqual({
      ...r,
      footer: '멈춤 · 오늘',
      goalLabel: '목표 1시간',
      running: false,
      baseSeconds: 1800,
      originMs: NOW + 1000,
      capMs: NOW + 1000,
    });
    const noGoal = pipFrame(dash({ read: 60 }), NOW, { ...r, goalSeconds: 0 })!;
    expect([noGoal.footer, noGoal.goalLabel]).toEqual(['멈춤 · 오늘', '']);
    expect(pipFrame(dash({ read: 3600, goal: 3600 }), NOW, r)!.goalLabel).toBe('목표 1시간 채움'); // 멈춘 창도 오늘 몫으로 가른다
    const s = pipFrame(dash({ study: iso(at(21)) }), NOW, null)!;
    const sStop = pipFrame(dash(), at(21, 25), s)!;
    expect(sStop).toEqual({ ...s, footer: '멈춤', running: false, baseSeconds: 25 * 60, originMs: at(21, 25), capMs: at(21, 25) });
    expect(pipSeconds(sStop, at(23))).toBe(25 * 60);
    // 상한에 닿은 공부 — 6시간에서 굳는다
    const long = pipFrame(dash({ study: iso(at(10)) }), at(12), null)!;
    const capped = pipFrame(dash(), at(20), long)!;
    expect(capped.baseSeconds).toBe(6 * 3600);
    expect(pipFrame(dash(), at(21), capped)!.baseSeconds).toBe(6 * 3600);
  });

  test('PiP REQ-01 · 독서 · 공부가 둘 다 열려 있으면 독서(widgetPayload와 같은 순서)', () => {
    expect(pipFrame(dash({ reading: iso(at(21)), study: iso(at(20)) }), NOW, null)!.mode).toBe('reading');
  });

  test('PiP REQ-07 · 돌아가기: 독서 = 그 책 여백 · 책 없으면 none · 공부 = null(앱만 — PR-2에서 필기) · 앱이 앞에 오는 중(inactive) · 뒤(background) 모두 받는다', () => {
    const r = pipFrame(dash({ reading: iso(at(21)) }), NOW, null);
    expect(pipRestore(r, { appState: 'inactive', at: NOW })).toBe('/margin/7');
    expect(pipRestore(r, { appState: 'background', at: NOW })).toBe('/margin/7');
    const none = pipFrame(dash({ reading: iso(at(21)), title: null }), NOW, null);
    expect(pipRestore(none, { appState: 'inactive', at: NOW })).toBe('/margin/none');
    const s = pipFrame(dash({ study: iso(at(21)) }), NOW, null);
    expect(pipRestore(s, { appState: 'inactive', at: NOW })).toBeNull();
    // 멈춘 독서 창도 그 책
    expect(pipRestore(pipFrame(dash(), NOW, r), { appState: 'background', at: NOW })).toBe('/margin/7');
  });
});
