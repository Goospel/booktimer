// 홈 계기 정지 그림(앱 UI 개편 U3a-2 — 언어 1.7-6 · 7 · 10 · 11 · 1.10). 시안 G-home.dc.html 자체 점검(407~428행)을 앱 lib로 옮긴 견본이다.
import { dialSegments, headerDateLabel, smallTextParts, streakBars, tapeWindow } from './gauge';
import { goalProgress, nextMidnightOf, textChunks } from './goalProgress';

const HOUR = 3600;
const NOW = new Date(2026, 10, 19, 20, 0).getTime();
/**
 * 연속 표식 견본은 실제 goalProgress가 낸 값으로만 만든다 — 서버 연속과 보일 연속을 따로 넣으면 나올 수 없는 상태를 시험한다(리뷰 I-1).
 * ended = 끝난 세션 몫(초) · server = 서버 goalStreak(끝난 몫으로 오늘을 채웠으면 오늘부터 센다) · running = 측정 중이면 진행 중 몫(초), 측정 전이면 null
 */
const bars = (ended: number, goal: number, server: number, running: number | null) =>
  streakBars({
    progress: goalProgress({ todayRead: ended, goal, activeStartedAt: running === null ? null : NOW - running * 1000, now: NOW, nextMidnight: nextMidnightOf(NOW), goalStreak: server }),
    goal,
    measuring: running !== null,
  });

describe('headerDateLabel(REQ-455)', () => {
  test('REQ-455 · headerDateLabel — 11월 19일 목요일 · 자정 경계(23:59:59 → 다음 날 0시) · 1월 1일', () => {
    expect(headerDateLabel(new Date(2026, 10, 19, 9, 41).getTime())).toBe('11월 19일 목요일');
    expect(headerDateLabel(new Date(2026, 10, 19, 23, 59, 59).getTime())).toBe('11월 19일 목요일');
    expect(headerDateLabel(new Date(2026, 10, 20, 0, 0, 0).getTime())).toBe('11월 20일 금요일');
    expect(headerDateLabel(new Date(2027, 0, 1, 0, 0, 0).getTime())).toBe('1월 1일 금요일');
    expect(headerDateLabel(new Date(2026, 10, 22, 12).getTime())).toBe('11월 22일 일요일'); // 요일 배열 0 = 일(일 · 월 맞바꿈이 잡힌다)
  });
});

describe('다이얼 · 연속(REQ-453 · 1.7-6 · 1.7-11)', () => {
  test('REQ-453 · 다이얼 · 연속은 안 읽은 날(측정 전 1분 미만) · 목표 없음에서 없다(null)', () => {
    expect(dialSegments(59, HOUR, false)).toBeNull(); // 안 읽은 날
    expect(bars(59, HOUR, 12, null)).toBeNull();
    expect(dialSegments(1920, 0, false)).toBeNull(); // 목표 없음
    expect(dialSegments(1920, 0, true)).toBeNull();
    expect(bars(1920, 0, 12, 0)).toBeNull();
    // 양성 대조 — 같은 날을 측정 중으로 보면 칸이 선다(측정 중엔 0분이어도 읽은 날이다)
    expect(dialSegments(0, HOUR, true)).toHaveLength(6);
    expect(bars(0, HOUR, 12, 0)).not.toBeNull();
    expect(dialSegments(60, HOUR, false)).toHaveLength(6); // 1분부터 읽은 날
  });

  test('REQ-453 · 목표를 넘기면 여섯 칸 모두 ink · 넘친 몫은 그리지 않는다', () => {
    for (const s of [HOUR, 1.5 * HOUR, 6 * HOUR]) {
      expect(dialSegments(s, HOUR, true)).toEqual(Array.from({ length: 6 }, () => ({ fill: 'ink', signal: false })));
      expect(dialSegments(s, HOUR, false)).toHaveLength(6);
    }
  });

  test('REQ-453 · dialSegments — floor(오늘 ÷ (목표 ÷ 6)) · 최대 6 · 측정 중에만 지금 칸 signal', () => {
    const inks = (s: ReturnType<typeof dialSegments>) => s!.filter((g) => g.fill === 'ink').length;
    const sig = (s: ReturnType<typeof dialSegments>) => s!.findIndex((g) => g.signal);
    expect(inks(dialSegments(1920, HOUR, true))).toBe(3); // 32분 / 1시간 — 시안 427행
    expect(sig(dialSegments(1920, HOUR, true))).toBe(3);
    expect(dialSegments(1920, HOUR, false)!.some((g) => g.signal)).toBe(false); // 측정 전엔 신호 0
    expect(inks(dialSegments(599, HOUR, true))).toBe(0); // 한 칸 = 10분 경계
    expect(inks(dialSegments(600, HOUR, true))).toBe(1);
    expect(inks(dialSegments(449, 45 * 60, true))).toBe(0); // 목표 45분 = 칸 7분 30초(나눗셈 소수 자리)
    expect(inks(dialSegments(450, 45 * 60, true))).toBe(1);
    expect(inks(dialSegments(HOUR - 1, HOUR, true))).toBe(5);
    expect(sig(dialSegments(HOUR - 1, HOUR, true))).toBe(5);
    expect(sig(dialSegments(0, HOUR, true))).toBe(0);
  });

  test('1.7-11 · streakBars — 지난 막대 = 보일 연속 − (오늘 채웠으면 1) · 12개까지 · 오늘 막대 빈 · 측정 중 signal · 채움 · 연속이 없으면 null', () => {
    expect(bars(1920, HOUR, 12, null)).toEqual({ past: 12, today: 'empty', text: '12일째' });
    expect(bars(1900, HOUR, 12, 20)).toEqual({ past: 12, today: 'live', text: '12일째' }); // 오늘 막대 이름은 서재와 한 함수(goalProgress.streakBars)
    // 측정 중에 처음 채움 — 서버는 어제까지 12 · 보일 연속 13 · 지난 막대 12 + 오늘 채움 1 = 글자와 같은 13
    expect(bars(3000, HOUR, 12, 600)).toEqual({ past: 12, today: 'filled', text: '13일째' });
    expect(bars(3000, HOUR, 3, 600)?.past).toBe(3); // 양성 대조 — 서버가 아직 오늘을 안 셌다
    // 리뷰 I-1 — 끝난 세션으로 오늘을 채움: 서버가 오늘부터 3을 센다 → 지난 막대 2 + 오늘 1 = 「3일째」
    expect(bars(HOUR, HOUR, 3, null)).toEqual({ past: 2, today: 'filled', text: '3일째' });
    expect(bars(HOUR, HOUR, 3, 60)).toEqual({ past: 2, today: 'filled', text: '3일째' }); // 채운 뒤 다시 측정 — +1 없음
    expect(bars(HOUR, HOUR, 1, null)).toEqual({ past: 0, today: 'filled', text: '1일째' }); // 첫날 채움
    expect(bars(1920, HOUR, 20, null)?.past).toBe(12); // 12개까지
    expect(bars(HOUR, HOUR, 13, null)?.past).toBe(12); // 채운 날 13 → 지난 12(상한과 겹치는 경계)
    expect(bars(1920, HOUR, 3, null)?.past).toBe(3);
    expect(bars(1920, HOUR, 0, 0)).toBeNull(); // 연속 0
  });
});

describe('테이프 창(REQ-453 · 1.7-7)', () => {
  const mins = (w: ReturnType<typeof tapeWindow>) => w.labels.map((l) => l.minute);
  test('REQ-453 · 테이프 창은 0분 왼쪽을 비운다(음수 분 0) · 목표 분 눈금은 측정 중 · 창 안일 때만', () => {
    const zero = tapeWindow(0, HOUR, true);
    expect(mins(zero)).toEqual([0, 1, 2]); // 시안 424행 — 「-1」을 그리지 않는다
    expect(zero.labels.map((l) => l.x)).toEqual([480, 960, 1440]);
    expect(zero.blankLeft).toBe(true);
    expect(tapeWindow(60, HOUR, true).blankLeft).toBe(false); // 1분부터는 왼쪽 0분 숫자가 선다(리뷰 M-1 ①)
    expect(tapeWindow(59, HOUR, true).blankLeft).toBe(true);
    const mid = tapeWindow(1920, HOUR, true);
    expect(mins(mid)).toEqual([31, 32, 33, 34]);
    expect(mid.labels.map((l) => l.x)).toEqual([0, 480, 960, 1440]);
    expect(mid.blankLeft).toBe(false);
    expect(mid.labels.some((l) => l.goal)).toBe(false); // 목표 분(60)이 창 밖
    // 시안 425행 — 59분이면 60분 눈금이 창 안 · 측정 중에만
    expect(tapeWindow(59 * 60, HOUR, true).labels.filter((l) => l.goal).map((l) => l.minute)).toEqual([60]);
    expect(tapeWindow(59 * 60, HOUR, false).labels.some((l) => l.goal)).toBe(false);
    expect(tapeWindow(59 * 60, 0, true).labels.some((l) => l.goal)).toBe(false); // 목표 없음엔 목표 눈금 0
  });

  test('1.7-7 · 테이프 자리 — 지금 분의 1분 눈금이 바늘 왼쪽 초 × 8에 선다(1초 = 8pt)', () => {
    expect(tapeWindow(1920, HOUR, true).shift).toBe(-480);
    expect(tapeWindow(1926, HOUR, true).shift).toBe(-528);
    expect(tapeWindow(1979, HOUR, true).shift).toBe(-952);
  });
});

describe('작은 글(1.7-10)', () => {
  test('1.7-10 · smallTextParts — textChunks 조각 · 「 / 」가 있을 때만 첫 조각 ink 500', () => {
    expect(smallTextParts('32분 / 1시간')).toEqual([{ text: '32분 /', strong: true }, { text: '1시간', strong: false }]);
    expect(smallTextParts('오늘 32분')).toEqual([{ text: '오늘 32분', strong: false }]);
    expect(smallTextParts('하루 목표 1시간')).toEqual([{ text: '하루 목표 1시간', strong: false }]);
    for (const t of ['1시간 12분 / 1시간 30분', '오늘 0분', '하루 목표 30분']) expect(smallTextParts(t).map((c) => c.text)).toEqual(textChunks(t));
  });
});
