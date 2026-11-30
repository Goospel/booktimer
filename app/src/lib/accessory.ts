// 탭 바 위 액세서리 판정(앱 UI 개편 U3b — 언어 1.7-17 · 1.10 ④ · REQ-477). 측정 중이면 모든 탭 · 모든 스크롤 자리에서 보인다 — 측정 전엔 없다.
// 입력은 보이는 대시보드(effectiveDashboard) 하나 — 상한(6시간 10분) 판정 · 오프라인 원장은 거기서 끝났다. 독서 · 공부는 서로를 막아 동시에 켜지지 않는다.
import type { Dashboard } from '../api/types';

export type AccessoryState = { mode: 'reading' | 'study'; label: '읽는 중' | '공부 중'; title: string | null; startedAt: number; href: '/' | '/study' };

export function accessoryOf(d: Dashboard | null): AccessoryState | null {
  if (d?.hasActiveSession && d.activeStartedAt) {
    return { mode: 'reading', label: '읽는 중', title: d.activeBook?.title ?? d.activeBookTitle ?? null, startedAt: Date.parse(d.activeStartedAt), href: '/' };
  }
  if (d?.study.hasActiveSession && d.study.activeStartedAt) {
    return { mode: 'study', label: '공부 중', title: d.study.activeBook?.title ?? null, startedAt: Date.parse(d.study.activeStartedAt), href: '/study' };
  }
  return null;
}
