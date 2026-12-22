// PiP 창 상태 · 네이티브 호출 · 창 단추 누름 처리(설계 2026-12-20 §5.4). 판정은 pip.ts 순수 함수, 측정은 기존 startMeasure · stopMeasure(기기 원장).
// surfaceSync를 import하지 않는다 — 순환을 피해 sync · resync를 받는다. TOKEN_PATHS 밖이라 개발 로그에 값을 실어도 된다.
import { type NativeFrame, native } from '../../modules/pip';
import { reading, study } from '../api/client';
import type { Dashboard } from '../api/types';
import { capActive, type MeasureMode } from './measureLedger';
import { TOGGLE_GAP_MS, repeatGate } from './measureShortcut';
import { type MeasureDeps, startMeasure, stopMeasure } from './measureStart';
import { confirmedOf, loadDashboard, measureStore } from './measureSync';
import { PIP_PAINT_MS, PIP_POLICY, PIP_SIGNALS, type PipFrame, type PipMarks, type PipPolicy, type PipSignal, pipDropReason, pipFrame, pipOptions, pipPressed, pipResyncAt, pipRestore, pipToggle } from './pip';
import { effectiveDashboard } from './visibleDashboard';

let last: PipFrame | null = null; // 참값 창(멈춤 창의 모드 · 책 기억)
let painted: { at: number; frame: PipFrame } | null = null; // 판정을 기다리는 누름의 그림 — 참값 대신 보인다(REQ-20)
let opened = -1; // 여백을 이미 연 창(will-start 시각)
let marks: Partial<Record<PipSignal, number>> = {};
let policy: PipPolicy = PIP_POLICY;
let configured = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let line: Promise<unknown> = Promise.resolve(); // 누름 줄 — 한 번에 하나
const gate = repeatGate(TOGGLE_GAP_MS); // shortcut: 모듈에 문 하나 — 다시 로그인해도 이어지지만 700ms라 무해

const devLog = (s: string) => {
  if (__DEV__) console.log(s);
};
const usable = () => native !== null && native.isSupported();

const toNative = (f: PipFrame): NativeFrame => ({
  mode: f.mode,
  title: f.title,
  footer: f.footer,
  goalLabel: f.goalLabel,
  running: f.running,
  baseSeconds: f.baseSeconds,
  originMs: f.originMs,
  capMs: f.capMs,
  goalSeconds: f.goalSeconds,
});

/** 보일 창을 네이티브에 — 판정을 기다리는 누른 그림이 있으면 그것, 없으면 참값 */
function push(): void {
  const f = painted?.frame ?? last;
  native?.update(f && toNative(f)).catch((e) => console.warn('pip', e));
}

export const lastPipFrame = (): PipFrame | null => last;
export const pipMarks = (): PipMarks => marks;

/** 표면 맞추기 한 판마다(surfaceSync) — 창 값을 다시 정해 네이티브에 넘기고, 자정 · 상한에 다시 맞출 타이머를 건다 */
export function syncPip(d: Dashboard, now: number, resync: () => void): void {
  if (!native || !usable()) return;
  if (!configured) {
    configured = true;
    const o = pipOptions(process.env.EXPO_PUBLIC_PIP, __DEV__);
    policy = o.policy;
    const n = o.native;
    devLog(
      `[pip] opts back=${+n.back} size=${n.size} alpha=${n.alpha} mix=${+n.mix} silent=${+n.silent} linear=${+n.linear} live=${+n.live} tb=${+n.tb} prohibit=${+n.prohibit} hold=${n.hold} defer=${policy.deferMs} pre=${policy.preMs} int=${policy.intMs} cancel=${policy.cancel.join('+')}`,
    );
    native.configure(n).catch((e) => console.warn('pip', e));
  }
  last = pipFrame(d, now, last);
  // 신뢰 경계 — Swift Int(Double)는 NaN · 무한대에서 앱을 죽인다. 깨진 판은 버리고 창을 닫는다
  if (last && ![last.baseSeconds, last.originMs, last.capMs, last.goalSeconds].every(Number.isFinite)) last = null;
  push();
  if (timer) clearTimeout(timer);
  timer = null;
  const at = last && pipResyncAt(last, now);
  if (at)
    timer = setTimeout(() => {
      timer = null;
      devLog('[pip] resync');
      resync();
    }, at - now);
}

/** 로그인 화면이 되면(clearSurfaces) — 창을 닫고 자동 시작을 끈다(REQ-11) */
export function clearPip(): void {
  last = null;
  painted = null;
  marks = {};
  if (timer) clearTimeout(timer);
  timer = null;
  push();
}

/** 말로 쓰기가 소리 세션을 놓은 직후 — 측정 중이면 섞는 설정으로 다시 잡는다(REQ-09) */
export function reassertPipAudio(): void {
  if (last?.running && native && usable()) native.reassertAudio().catch(() => undefined);
}

export function notePipState(e: { state: string; at: number }): void {
  if (!(PIP_SIGNALS as readonly string[]).includes(e.state)) return;
  marks[e.state as PipSignal] = e.at;
  if (!painted || !pipDropReason(painted.at, marks, policy)) return;
  painted = null; // 시스템이 부른 멈춤이었다(✕ · 전화) — 판정 끝을 기다리지 않고 참값으로(REQ-22)
  push();
}

/** 확대 단추로 돌아왔으면 열 주소 — 창 하나에 한 번(여백이 두 장 열리지 않게 — REQ-07) */
export function takePipRestore(): string | null {
  const shown = marks['will-start'] ?? 0;
  const href = pipRestore(last, marks);
  if (href === null || opened === shown) return null;
  opened = shown;
  return href;
}

export interface PipToggleDeps {
  store: MeasureDeps['store'];
  load: () => Promise<unknown>;
  serverStop: Record<MeasureMode, () => Promise<unknown>>;
}

/**
 * 창 단추 누름 — 오자마자: 상태 판정 → 700ms 문 → 누른 그림. 그다음 줄을 세워 하나씩: 미룸 → 시스템 정지 가르기 → 측정 → 끝에 늘 sync 한 번.
 * 돌려주는 값 = 로그 꼬리
 */
export function handlePipToggle(
  e: { playing: boolean; at: number },
  deps: {
    sync: () => Promise<unknown>;
    now?: () => number;
    wait?: (ms: number) => Promise<void>;
    run?: (act: 'start' | 'stop', f: PipFrame, at: number) => Promise<{ error?: string; info?: string }>;
  },
): Promise<string> {
  const now = deps.now ?? Date.now;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const run = deps.run ?? runPipToggle;
  const seen = painted?.frame ?? last;
  const fresh = pipToggle(seen, e.playing, e.at, now()) !== null && gate(e.at);
  if (seen && fresh && !pipDropReason(e.at, marks, policy)) painted = { at: e.at, frame: pipPressed(seen, e.playing, e.at) };
  // 버린 누름도 한 번 보낸다 — 네이티브는 ‖를 받는 순간 초침을 세우고, 다음 update가 다시 돌린다
  void wait(PIP_PAINT_MS).then(() => {
    if (painted?.at === e.at) devLog(`[pip] press ${e.playing ? 'on' : 'off'} +${Math.round(now() - e.at)}ms`);
    push();
  });
  const job = line.then(async () => {
    const r = await decide();
    if (painted?.at === e.at) {
      painted = null; // 확정 · 버림 · 실패 — 이제 last가 참값이다
      push(); // sync는 앞 판(Live Activity · 위젯)이 밀려 있으면 늦다 — 기다리지 않는다
    }
    await deps.sync();
    return r;
  });
  async function decide(): Promise<string> {
    const f = last;
    const act = pipToggle(f, e.playing, e.at, e.at); // 늦게 온 누름은 위(fresh)에서 걸렀다 — 줄에서 기다린 시간은 세지 않는다
    if (!f || !act || !fresh) return 'skip';
    await wait(Math.max(0, e.at + policy.deferMs - now()));
    const why = pipDropReason(e.at, marks, policy);
    if (why) return `${act} drop ${why}`;
    try {
      const x = await run(act, f, e.at);
      if (x.error) return `${act} error ${x.error}`;
      // 확정 — 누른 그림이 참값이 된다. 누르기 전 창(f)에서 내야 끼어든 판이 늦은 시각으로 굳힌 공부 시계가 튀지 않는다. sync 전에 온 다음 누름도 이 창으로 판정한다
      if (last) last = pipPressed(f, act === 'start', e.at);
      return `${act} ok`;
    } catch (err) {
      return `${act} error ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  line = job.catch(() => undefined);
  return job;
}

const defaultDeps = (): PipToggleDeps => ({ store: measureStore, load: loadDashboard, serverStop: { reading: reading.stop, study: study.stop } });

/** ‖ = 그 모드 측정 정지 · ▶ = 앞 창의 모드 · 책으로 새 측정. 둘 다 누른 시각으로 기록한다 */
export async function runPipToggle(act: 'start' | 'stop', f: PipFrame, at: number, deps: PipToggleDeps = defaultDeps()): Promise<{ error?: string; info?: string }> {
  const base = { store: deps.store, load: deps.load, now: () => at };
  if (act === 'stop') return stopMeasure({ ...base, serverStop: deps.serverStop[f.mode] }, f.mode);
  // 보이는 대시보드로 독서 · 공부 어느 쪽이든 재는 중이면 막는다(startFromBook과 같은 셈)
  const s = deps.store.get();
  if (!s) return {};
  const d = s.base ? effectiveDashboard(s.base, s.ledger, at, confirmedOf(s)).d : null;
  const busy = d ? d.hasActiveSession || d.study.hasActiveSession : capActive(s.ledger, at).active !== null;
  return startMeasure(base, { mode: f.mode, bookId: f.bookId, bookTitle: f.bookTitle, blocked: busy });
}
