// 탭 바 위 액세서리 판정(앱 UI 개편 U3b — 언어 1.7-17 · 1.10 ④ · REQ-477). 측정 중이면 모든 탭 · 모든 스크롤 자리에서 보인다 — 측정 전엔 없다.
// 입력은 보이는 대시보드(effectiveDashboard) 하나 — 상한(6시간 10분) 판정 · 오프라인 원장은 거기서 끝났다. 독서 · 공부는 서로를 막아 동시에 켜지지 않는다.
import type { Dashboard } from '../api/types';
import { SESSION_CAP_MS } from './goalProgress';
import { DISPLAY_CAP_MS } from './liveActivity';

/** 탭 틀이 다시 판정할 때까지(ms) — 기기 측정은 시작 + 6시간(capActive) · 서버 측정은 시작 + 6시간 10분(REQ-375)에 꺼진다. 둘 다 지났으면 null */
export function accessoryRecheckDelay(startedAt: number, now: number): number | null {
  const at = [startedAt + SESSION_CAP_MS, startedAt + DISPLAY_CAP_MS].find((t) => t > now);
  return at === undefined ? null : at - now;
}

/** 누르면 가는 곳은 mode가 가른다 — 독서 = 홈 탭 · 공부 = 공부 층(REQ-566 — 공부는 길이 아니다) */
export type AccessoryState = { mode: 'reading' | 'study'; label: '읽는 중' | '공부 중'; title: string | null; startedAt: number };

export function accessoryOf(d: Dashboard | null): AccessoryState | null {
  if (d?.hasActiveSession && d.activeStartedAt) {
    return { mode: 'reading', label: '읽는 중', title: d.activeBook?.title ?? d.activeBookTitle ?? null, startedAt: Date.parse(d.activeStartedAt) };
  }
  if (d?.study.hasActiveSession && d.study.activeStartedAt) {
    return { mode: 'study', label: '공부 중', title: d.study.activeBook?.title ?? null, startedAt: Date.parse(d.study.activeStartedAt) };
  }
  return null;
}
