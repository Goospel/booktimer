// PiP 창 값 · 판정(설계 2026-12-20 §5.2). 순수 함수만 — 네이티브(modules/pip)는 그리기 · 시계 · 신호만 하고 판정하지 않는다.
// 판정 규칙(누름 버리기 · 전화 · 실험 설정)은 여기만 고치면 된다 — 네이티브 빌드 없이 OTA로.
import type { NativeOptions } from '../../modules/pip';
import type { Dashboard } from '../api/types';
import { durationLabel } from './format';
import { nextMidnightOf, SESSION_CAP_MS } from './goalProgress';
import type { MeasureMode } from './measureLedger';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PipFrame {
  mode: MeasureMode;
  /** ▶ 대상(네이티브엔 안 보냄) */
  bookId: number | null;
  /** ▶ 다시 시작에 넘김(네이티브엔 안 보냄) */
  bookTitle: string | null;
  /** 창 첫 줄 — 독서 = 책 제목(없으면 ''), 공부 = 늘 ''(결정 5 — 시간만) */
  title: string;
  /** 상태 글 — 「읽는 중」 · 「공부 중」 · 「멈춤」 */
  footer: string;
  /** 오른쪽 아래 목표 글 — 「목표 30분」 · 채웠으면 「목표 채움」 · 목표 없음 · 공부면 '' */
  goalLabel: string;
  running: boolean;
  /** 이번 측정의 시작 — 큰 시계 = max(0, floor((min(t, cap) − start) / 1000))(REQ-30 — 홈 시계와 같은 수) */
  startMs: number;
  /** 오늘 합계(「오늘 N분」 · 막대) = base + max(0, floor((min(t, cap) − origin) / 1000)) */
  baseSeconds: number;
  originMs: number;
  capMs: number;
  /** > 0 이면 막대(독서만) */
  goalSeconds: number;
}

/** 네이티브 신호 이름 — Swift 소스에 따옴표째 같은 글자가 있어야 한다(PiP REQ-16 시험). 뜻은 설계 §5.3 신호 표 */
export const PIP_SIGNALS = ['possible-on', 'possible-off', 'suspended-on', 'suspended-off', 'will-start', 'started', 'failed',
  'will-stop', 'stopped', 'restore', 'stop-call', 'set-playing-on', 'set-playing-off', 'resign', 'background', 'foreground',
  'active', 'protected-off', 'protected-on', 'interrupt-began', 'interrupt-ended', 'audio-failed', 'prohibit-asked', 'call-began', 'call-ended'] as const;
export type PipSignal = (typeof PIP_SIGNALS)[number];
/** 신호 → 마지막으로 찍힌 시각(ms) */
export type PipMarks = Readonly<Partial<Record<PipSignal, number>>>;
export interface PipPolicy {
  deferMs: number;
  preMs: number;
  /** 끝 신호 없는 끼어들기를 믿는 최대 시간(ms) — 짝이 안 오면 이 뒤엔 누름을 받는다 */
  intMs: number;
  cancel: readonly PipSignal[];
}
/** 이보다 늦게 도착한 누름은 버린다(잠든 JS가 늦게 받은 ‖가 앱을 연 시각으로 정지하지 않게 — REQ-13) */
export const PIP_STALE_MS = 10_000;
/** 창 닫힘(will-stop · stopped) · 잠금(protected-off)이 누른 뒤 이 안에 왔으면 ✕ · 시스템이 함께 부른 멈춤으로 본다. 이보다 뒤면 사람이 ‖ 다음에 닫거나 잠근 것이다(REQ-23). 실측(2026-12-22): ✕가 부른 멈춤은 0~1ms(세 번), 사람이 ■ 뒤 되도록 빨리 ✕를 누르면 152 · 155ms · (2026-12-23) ‖ 뒤 되도록 빨리 잠그면 1538ms, 흐르는 창을 아이폰 옆 단추로 잠근 네 번엔 멈춤이 안 왔다 */
export const PIP_CLOSE_MS = 100;
/** 누른 그림을 그리기 전에 기다리는 시간 — ✕가 부른 누름은 이 안에 will-stop이 와서 그리지 않는다(REQ-22) */
export const PIP_PAINT_MS = 50;
// 잠정 기본값 — 스파이크(U-598 · U-599 · U-602 · U-605 · U-640 · U-641) 뒤 확정한다(설계 §7 게이트). intMs 2분도 잠정(U-605)
export const PIP_POLICY: PipPolicy = { deferMs: 1500, preMs: 1000, intMs: 120_000, cancel: ['will-stop', 'stopped', 'suspended-on', 'protected-off', 'interrupt-began'] };
// 잠정 기본값 — 스파이크(U-598 · U-599 · U-603 · U-605 · U-606) 뒤 확정한다. live=1이면 시간 범위가 끝이 없어 iOS가 「실시간」 배지를 그린다(REQ-29 — 되돌리기용)
export const PIP_NATIVE_DEFAULTS: NativeOptions = { back: true, size: 40, alpha: 1, mix: true, silent: false, linear: true, live: false, tb: true, prohibit: false };

/** 상태 글 — 확정 판(pipFrame)과 누른 그림(pipPressed)이 같은 글을 쓴다 */
const FOOTER: Record<MeasureMode, { on: string; off: string }> = {
  reading: { on: '읽는 중', off: '멈춤' },
  study: { on: '공부 중', off: '멈춤' },
};

/** 시작 시각(ms) — 못 읽으면 null(그 모드는 재지 않는 것으로 본다) */
function startOf(open: boolean | undefined, startedAt: string | null | undefined): number | null {
  if (!open || !startedAt) return null;
  const t = Date.parse(startedAt);
  return Number.isFinite(t) ? t : null;
}

/** 지금 창 값 — 독서가 먼저(widgetPayload와 같은 순서). 아무것도 안 재면 앞 창을 「멈춤」으로 잇고, 앞 창도 없으면 null */
export function pipFrame(d: Dashboard, now: number, last: PipFrame | null): PipFrame | null {
  const midnight = nextMidnightOf(now);
  const goalLabel = (goal: number, seconds: number) => (goal <= 0 ? '' : seconds >= goal ? '목표 채움' : `목표 ${durationLabel(goal)}`);
  const reading = startOf(d.hasActiveSession, d.activeStartedAt);
  if (reading !== null) {
    const goal = d.todayGoalSeconds;
    const f: PipFrame = {
      mode: 'reading',
      bookId: d.activeBook?.id ?? null,
      bookTitle: d.activeBook?.title ?? null,
      title: d.activeBookTitle ?? '',
      footer: FOOTER.reading.on,
      goalLabel: '',
      running: true,
      startMs: reading,
      baseSeconds: d.todayReadSeconds,
      originMs: Math.max(reading, midnight - DAY_MS),
      capMs: Math.min(reading + SESSION_CAP_MS, midnight),
      goalSeconds: goal,
    };
    return { ...f, goalLabel: goalLabel(goal, pipSeconds(f, now)) };
  }
  const study = startOf(d.study?.hasActiveSession, d.study?.activeStartedAt);
  if (study !== null) {
    return {
      mode: 'study',
      bookId: d.study.activeBook?.id ?? null,
      bookTitle: d.study.activeBook?.title ?? null,
      title: '',
      footer: FOOTER.study.on,
      goalLabel: '',
      running: true,
      startMs: study,
      baseSeconds: 0,
      originMs: study,
      capMs: study + SESSION_CAP_MS,
      goalSeconds: 0,
    };
  }
  if (!last) return null;
  const off = pipPressed(last, false, now);
  // shortcut: 웹 · 앱에서 멈춘 측정의 굳힌 큰 시계는 멈춤을 안 「판」의 시각으로 센다 — 창 ‖는 pipSync가 누른 시각으로 먼저 굳힌다
  if (last.mode === 'study') return off;
  const goal = d.todayGoalSeconds;
  return { ...off, goalLabel: goalLabel(goal, d.todayReadSeconds), baseSeconds: d.todayReadSeconds, goalSeconds: goal };
}

/** 누른 뒤의 창 — 판정을 기다리지 않고 먼저 그릴 그림(REQ-20). 확정 판과 글 · 단추 · 시계가 같아야 깜빡이지 않는다(REQ-21) */
export function pipPressed(f: PipFrame, playing: boolean, at: number): PipFrame {
  // 큰 시계의 끝 = 멈춘 시각(많아야 6시간) — 독서 cap의 자정은 오늘 합계만 자른다. 이미 멈춘 창은 그 자리 그대로
  if (!playing) return { ...f, footer: FOOTER[f.mode].off, running: false, baseSeconds: pipSeconds(f, at), originMs: at, capMs: f.running ? Math.min(at, f.startMs + SESSION_CAP_MS) : f.capMs };
  const cap = at + SESSION_CAP_MS;
  const on = { ...f, footer: FOOTER[f.mode].on, running: true, startMs: at, originMs: at };
  return f.mode === 'study' ? { ...on, baseSeconds: 0, capMs: cap } : { ...on, capMs: Math.min(cap, nextMidnightOf(at)) };
}

/** 큰 시계(초) = 이번에 읽은 시간 — Swift PipValues.clock과 같은 셈 */
export function pipClock(f: PipFrame, t: number): number {
  return Math.max(0, Math.floor((Math.min(t, f.capMs) - f.startMs) / 1000));
}

/** 오늘 합계(초 — 공부는 이번 시간) — Swift PipValues.seconds와 같은 셈 */
export function pipSeconds(f: PipFrame, t: number): number {
  return f.baseSeconds + Math.max(0, Math.floor((Math.min(t, f.capMs) - f.originMs) / 1000));
}

/**
 * 다시 맞출 시각 — 흐르는 창은 cap + 1초(독서 cap엔 자정이 들어 있다), 이미 지났으면 null(되풀이 0). 멈춘 창은 다음 자정 + 1초.
 * 흐르는 창이 그보다 먼저 목표를 채우면 그 순간(목표 글을 「채움」으로 — 글 조립은 JS 몫이라 네이티브는 모른다)
 */
export function pipResyncAt(f: PipFrame, now: number): number | null {
  if (!f.running) return nextMidnightOf(now) + 1000;
  const t = f.capMs + 1000;
  const goalAt = f.originMs + (f.goalSeconds - f.baseSeconds) * 1000;
  if (f.goalSeconds > 0 && goalAt > now && goalAt < t) return goalAt;
  return t > now ? t : null;
}

/** 창 단추 누름 → 할 일. 사람이 누른 것인지는 pipDropReason이 따로 가른다 */
export function pipToggle(f: PipFrame | null, playing: boolean, at: number, now: number): 'start' | 'stop' | null {
  if (!f || now - at > PIP_STALE_MS) return null;
  if (playing && !f.running) return 'start';
  if (!playing && f.running) return 'stop';
  return null;
}

const between = (t: number | undefined, from: number, to: number) => t !== undefined && t >= from && t <= to;

/** 그 시각에 창이 떠 있었나 — 전화가 창을 먼저 닫았을 수 있어, 닫힌 지 preMs까지는 떠 있던 것으로 본다(REQ-25) */
export function pipShown(at: number, marks: PipMarks, p: PipPolicy): boolean {
  const open = marks['will-start'];
  const shut = Math.max(marks.stopped ?? 0, marks.failed ?? 0);
  return open !== undefined && (open > shut || shut >= at - p.preMs);
}

/**
 * 시스템이 부른 누름인가 — 끼어들기 중의 ‖이거나 누른 시각 앞 preMs ~ 뒤 deferMs(창 닫힘 · 잠금은 PIP_CLOSE_MS)에 취소 신호가 찍혔으면 그 이유, 아니면 null(사람이 누른 것).
 * 끼어들기 중 = began ≤ at이고, 그 뒤 at까지 ended도 앱이 앞에 온 신호(foreground · active · started)도 ▶(set-playing-on — 다시 튼 창이면 끝난 것이다)도 없고, at − began ≤ intMs.
 * iOS는 began마다 ended를 보장하지 않는다 — 짝 없는 began 하나가 그 뒤 누름을 모두 버리지 않게 끝을 둔다(PR 1524 리뷰)
 */
export function pipDropReason(at: number, marks: PipMarks, p: PipPolicy, playing = false): string | null {
  const near = (s: PipSignal, after = p.deferMs) => between(marks[s], at - p.preMs, at + after);
  if (playing) {
    if (near('call-began')) return 'call-began';
    // iOS는 자기가 멈춘 것만 다시 튼다 — 그 통화 동안(벨 때든 받을 때든) ‖가 왔던 통화만, 끝나는 순간의 ▶를 의심한다(REQ-26).
    // 그 조건이 없으면 통화 동안 잠든 앱이 「끝」을 ▶와 함께 늦게 받아, 사람이 누른 첫 ▶를 버린다
    // shortcut: 마지막 벨만 기억한다 — 통화 대기로 둘째 벨이 울리면 첫 벨 때의 ‖를 놓친다. 실제로 그런 기록이 나오면 첫 벨도 기억한다
    const rang = marks['call-began'];
    const ended = marks['call-ended'] ?? 0; // 벨보다 앞이면 앞 통화의 끝 — 이번 통화는 아직 끝 신호가 없다
    if (rang !== undefined && between(marks['set-playing-off'], rang - p.preMs, ended >= rang ? ended + p.deferMs : at)) {
      if (near('call-ended')) return 'call-ended';
      if (near('interrupt-ended')) return 'interrupt-ended';
    }
  } else {
    if (near('call-began')) return null; // 전화와 함께 온 ‖ — 시스템이 불렀어도 지킨다(전화는 멈춘다 — REQ-25)
    const began = marks['interrupt-began'];
    if (began !== undefined && began <= at && at - began <= p.intMs) {
      const over = (['interrupt-ended', 'foreground', 'active', 'started', 'set-playing-on'] as const).some((s) => s === 'interrupt-ended' ? between(marks[s], began, at) : between(marks[s], began + 1, at));
      if (!over) return 'interrupted';
    }
  }
  for (const s of p.cancel) if (near(s, s === 'will-stop' || s === 'stopped' || s === 'protected-off' ? PIP_CLOSE_MS : p.deferMs)) return s;
  return null;
}

const BOOL_KEYS = ['back', 'mix', 'silent', 'linear', 'live', 'tb', 'prohibit'] as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: string) => (/^-?\d+(\.\d+)?$/.test(v) ? Number(v) : null);

/** 실험 설정 — 개발 빌드에서만 EXPO_PUBLIC_PIP('back=0,size=2,defer=3000')를 읽는다. 모르는 키 · 깨진 값은 버리고 범위로 자른다 */
export function pipOptions(raw: string | undefined, dev: boolean): { native: NativeOptions; policy: PipPolicy } {
  const native: NativeOptions = { ...PIP_NATIVE_DEFAULTS };
  const policy: PipPolicy = { ...PIP_POLICY };
  if (!dev || !raw) return { native, policy };
  for (const pair of raw.split(',')) {
    const i = pair.indexOf('=');
    if (i < 0) continue;
    const k = pair.slice(0, i).trim();
    const v = pair.slice(i + 1).trim();
    if ((BOOL_KEYS as readonly string[]).includes(k)) {
      if (v === '1' || v === '0') native[k as (typeof BOOL_KEYS)[number]] = v === '1';
    } else if (k === 'cancel') {
      const names = v.split('+').filter(Boolean);
      const known = names.filter((n): n is PipSignal => (PIP_SIGNALS as readonly string[]).includes(n));
      if (names.length === 0 || known.length > 0) policy.cancel = known;
    } else {
      const n = num(v);
      if (n === null) continue;
      if (k === 'size') native.size = clamp(n, 1, 200);
      else if (k === 'alpha') native.alpha = clamp(n, 0, 1);
      else if (k === 'defer') policy.deferMs = clamp(n, 0, 15000);
      else if (k === 'pre') policy.preMs = clamp(n, 0, 15000);
      else if (k === 'int') policy.intMs = clamp(n, 0, 3_600_000);
    }
  }
  return { native, policy };
}
