// 공부 배치(앱 UI 개편 U4 — 언어 3.6 · 3.10 · REQ-457) · 큰 시계 한 줄 맞춤(언어 1.3.2 「큰 시계」 · 시안 G-study clockFit).
import { clockFit, studyLayout } from './studyLayout';

test('REQ-457 · 공부 배치 — 1143은 한 단 · 1144는 두 칸 · 1180은 서재 396 · 1366은 서재 480 상한에 두 칸 묶음 가운데', () => {
  expect(studyLayout(390)).toEqual({ cols: 1 });
  expect(studyLayout(820)).toEqual({ cols: 1 }); // 세로 iPad · 분할
  expect(studyLayout(1143)).toEqual({ cols: 1 });
  // 문턱 그 자리 — 서재 = 남는 폭(1144 − 48 × 3 − 640)
  expect(studyLayout(1144)).toEqual({ cols: 2, outer: 48, housing: 640, gap: 48, shelf: 360, width: 1144 });
  expect(studyLayout(1180)).toEqual({ cols: 2, outer: 48, housing: 640, gap: 48, shelf: 396, width: 1180 }); // 시안 G-study-ipad 판
  // 서재는 480에서 멈추고 묶음 폭(48 + 640 + 48 + 480 + 48)이 화면보다 좁아진다 — 화면이 가운데에 둔다
  expect(studyLayout(1366)).toEqual({ cols: 2, outer: 48, housing: 640, gap: 48, shelf: 480, width: 1264 });
});

test('큰 시계 맞춤 — 칸 318에 「25:13」은 104 그대로 · 「1:00:00」은 한 줄로 준다(약 79pt) · 폭을 모르면 줄이지 않는다', () => {
  expect(clockFit(318, '25:13')).toBe(1);
  expect(clockFit(318, '59:59')).toBe(1);
  const f = clockFit(318, '1:00:00');
  expect(f).toBeLessThan(1);
  expect(f * 7 * (104 * 0.6 - 2.5)).toBeLessThanOrEqual(318); // 한 줄에 든다
  expect(Math.round(f * 104)).toBe(79);
  expect(clockFit(640 - 32, '1:00:00')).toBe(1); // iPad 하우징 안쪽 608 — 일곱 자도 104 그대로
  expect(clockFit(0, '1:00:00')).toBe(1); // 첫 그림(재기 전)
});
