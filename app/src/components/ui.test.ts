import { color, layout } from '../theme/tokens';
import { base, fontScales, hitShort } from './ui';

// 판독값 · 큰 시계(큰 글자 상한 1.0)는 시스템 글자 크기를 따라가지 않는다 — 자리 기둥이 칸 높이 52 · 104를 고정으로 굴려,
// 작은 글자(0.82배)에서 글자만 줄면 칸이 어긋나 틀린 숫자가 창에 든다(D2 1-3 실기기 · 2026-12-01).
test('D2 1-3 · 판독값 · 큰 시계는 글자 크기를 따라가지 않고, 다른 단계 · 옛 단계는 따라간다', () => {
  expect(fontScales('readout')).toBe(false);
  expect(fontScales('bigClock')).toBe(false);
  for (const v of ['body', 'foot', 'key', 'display', 'gauge', 'tick'] as const) expect(fontScales(v)).toBe(true);
  expect(fontScales('D2')).toBe(true); // 옛 단계(다리 파일)는 그대로
});

// 개발 모드 누름 검사 — 레이아웃이 소수점 오차(43.99997)로 오는 44는 모자람이 아니다(D2 Metro 「더 보기」 거짓 경고)
test('D2 · 누름 영역 검사는 0.5 미만 소수점 오차를 모자람으로 세지 않는다', () => {
  expect(hitShort(60, 43.999969482421875)).toBe(false);
  expect(hitShort(44, 44)).toBe(false);
  expect(hitShort(60, 43.4)).toBe(true);
  expect(hitShort(43, 60)).toBe(true);
});

// 언어 1.4 · 1.7 — 누름 크기는 레이아웃으로 확보한다(hitSlop으로 채우지 않는다). REQ-56.
// 색은 toEqual로 견준다 — jest에서 color.*는 DynamicColorIOS 객체라 not.toBe는 객체 동일성만 봐서 늘 통과다.

test('REQ-56 · 키 높이는 하우징 안 44 · 폭 가득 48이고, 링크 · 행 · 스위치 행 · 분할 칸도 44 이상이다', () => {
  for (const s of [base.ink, base.outline]) {
    expect(s.minHeight).toBe(layout.hit);
    expect(s.minWidth).toBeGreaterThanOrEqual(layout.hit);
  }
  expect(layout.hit).toBe(44);
  expect(base.full.minHeight).toBe(layout.keyFull);
  expect(layout.keyFull).toBe(48);
  expect(base.text.minHeight).toBeGreaterThanOrEqual(layout.hit);
  expect(base.text.minWidth).toBeGreaterThanOrEqual(layout.hit);
  expect(base.row.minHeight).toBeGreaterThanOrEqual(layout.hit);
  expect(base.switchRow.minHeight).toBe(layout.keyFull);
  expect(base.segment.minHeight).toBeGreaterThanOrEqual(layout.hit);
  expect(base.segment.minWidth).toBeGreaterThanOrEqual(layout.hit);
});

test('REQ-56 · 입력칸은 높이 48 · 경계 1 mark이고 line이 아니다', () => {
  expect(base.field.minHeight).toBe(layout.keyFull);
  expect(base.field.borderWidth).toBe(1);
  expect(base.field.borderColor).toEqual(color.mark);
  expect(base.field.borderColor).not.toEqual(color.line);
});

test('REQ-56 · 글 행은 선을 그리지 않는다 — 선은 RowGroup이 행 사이에만(언어 1.7-12)', () => {
  expect(base.row).not.toHaveProperty('borderBottomWidth');
});
