// 홈 ↔ 공부 밀어 바꾸기(설계 2026-12-04 study-swipe-switch 8.3) — 순수(react · reanimated import 0). 'worklet' 함수는 끌기가 UI 스레드에서 부른다.
// 값은 시안 G-switch 417-420(조절 상수). 부등호는 시안 447 settleOpen처럼 엄격하다 — 정확히 절반 · 정확히 500은 넘은 것이 아니다(463 양성 대조).
export const SWITCH_SLOP = 10; // pt — 가로로 먼저 이만큼이면 전환 · 세로로 먼저면 그 손은 끝까지 스크롤 몫(417 · 529-533)
export const SWITCH_FLING = 500; // pt/s — 놓을 때 이 속도를 넘으면 거리와 상관없이 그 방향(419)
export const SWITCH_HALF = 0.5; // 폭의 비율 — 넘어야 열림(418)

/** 끄는 동안 진행 p(0 = 독서 · 1 = 공부) — 잡은 순간의 p(start)에서 활성된 뒤 손가락이 간 만큼(translationX − activatedAt). 폭 0이면 잡은 값.
 * 손가락 오른쪽(+)이 공부 쪽 — 공부는 홈 왼쪽에 있다(시안 445). 0 · 1 밖으로 안 간다 = 홈 오→왼 · 공부 왼→오는 받기만 */
export function progressOf(start: number, translationX: number, activatedAt: number, width: number): number {
  'worklet';
  if (width <= 0) return start;
  return Math.min(1, Math.max(0, start + (translationX - activatedAt) / width));
}

/** 정착할 쪽 — toward = 공부 쪽 속도(pt/s · 오른쪽으로 미는 속도가 +). 속도가 먼저, 아니면 절반을 넘었을 때만 공부 */
export function switchTarget(p: number, toward: number): 0 | 1 {
  'worklet';
  if (toward > SWITCH_FLING) return 1;
  if (toward < -SWITCH_FLING) return 0;
  return p > SWITCH_HALF ? 1 : 0;
}

// 놓는 속도 — 시안 448-453 releaseVelocity 그대로(결정 5). 끊긴 손(전화 · 알림 센터)은 속도 0 → 놓은 자리로(567)
export const SAMPLE_MS = 24; // 표본 창 — 직전 표본에서 이만큼 지난 사건마다 속도를 다시 잰다(538)
export const STILL_MS = 100; // 마지막 표본 뒤 이만큼 이상 멈췄다 놓으면 0(450)
export const QUICK_MS = 80; // 표본이 없을 때 손 전체 평균을 믿는 짧은 손 — 이보다 짧아야(420 · 452)

/** 놓는 속도(pt/s · 공부 쪽 +) — fling = 손을 뗐다(끊긴 손은 false) · sinceLast = 마지막 표본(없으면 손 댄 때)부터 ms · sinceDown = 손 댄 때부터 ms
 * · sampled = 마지막 표본 창 속도(없으면 null) · whole = 손 댄 자리부터 놓은 자리까지 평균 속도 */
export function releaseVelocity(fling: boolean, sinceLast: number, sinceDown: number, sampled: number | null, whole: number): number {
  'worklet';
  if (!fling || sinceLast >= STILL_MS) return 0;
  if (sampled !== null) return sampled;
  return sinceDown < QUICK_MS ? whole : 0;
}

/** 첫 사용 안내를 배웠나 — 닫힌 쪽 절반에서 잡아(start < 0.5) 열림으로 놓은 손(시안 550). 액세서리 · 위젯 · VoiceOver 동작은 끌기를 지나지 않아 배우지 않는다 */
export function learnedBy(start: number, to: 0 | 1): boolean {
  'worklet';
  return to === 1 && start < SWITCH_HALF;
}

/** 열림이 바뀐 뒤 새로 걸 정착 — 목표가 이미 그쪽(손으로 놓아 가는 중)이면 null. 「손으로 놓았다」 표시 없이 목표 하나로 가린다 */
export function settleFor(target: 0 | 1, open: boolean): 0 | 1 | null {
  const want = open ? 1 : 0;
  return target === want ? null : want;
}

let open = false;
const listeners = new Set<() => void>();
/** 공부 열림 — 화면 밖(위젯 주소 · 로그아웃)에서도 바꾼다. 같은 값이면 알리지 않는다(widgetIntent 가게와 같은 꼴) · 메모리라 앱을 새로 켜면 닫힘(홈부터 — REQ-574) */
export const studySwitch = {
  get: (): boolean => open,
  set(v: boolean) {
    if (v === open) return;
    open = v;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

// ── 첫 사용 안내(REQ-569 · 6.1) — 보인 날 3일까지 · 손으로 밀어 한 번 열면 끝 ──
export type HintState = { days: number[]; learned: boolean }; // days = 보인 날의 nextMidnightOf
export const HINT_DAYS = 3;
export const HINT_KEY = 'booktimer.studySwitchHint';

/** 저장값 — 못 읽거나 꼴이 틀리면 처음 상태 */
export function parseHint(raw: string | null): HintState {
  try {
    const v = raw === null ? null : JSON.parse(raw);
    if (v && typeof v.learned === 'boolean' && Array.isArray(v.days) && v.days.every((d: unknown) => typeof d === 'number')) return { days: v.days, learned: v.learned };
  } catch {
    // 깨진 글 — 처음 상태
  }
  return { days: [], learned: false };
}

export function hintVisible(s: HintState, day: number): boolean {
  return !s.learned && (s.days.includes(day) || s.days.length < HINT_DAYS);
}

/** 그날 보였다 — 바뀔 것이 없으면(같은 날 · 배운 뒤 · 3일 가득) 받은 객체 그대로(그래야 setHint가 다시 그리지 · 쓰지 않는다) */
export function hintSeen(s: HintState, day: number): HintState {
  if (s.learned || s.days.includes(day) || s.days.length >= HINT_DAYS) return s;
  return { ...s, days: [...s.days, day] };
}

export function hintLearned(s: HintState): HintState {
  return s.learned ? s : { ...s, learned: true };
}
