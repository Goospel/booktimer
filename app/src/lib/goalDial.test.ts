// 서재 목표 시트 가로 눈금 다이얼(언어 3.5 · 1.9) — 스크롤 자리 ↔ 칸. 칸 = goalChoices 줄 하나.
import { goalChoices } from './goalProgress';
import { DIAL_CELL, dialIndex, dialOffset, startIndex } from './goalDial';

const N = goalChoices(0).length;

test('1.9 · 목표 다이얼 — 스크롤 자리 → 칸(반 칸 반올림 · 양 끝 고정) · 칸 → 자리 · 칸 수 = goalChoices 수', () => {
  expect(DIAL_CELL).toBe(72);
  expect(N).toBe(8);
  expect(dialIndex(0, 72, N)).toBe(0);
  expect(dialIndex(35.9, 72, N)).toBe(0);
  expect(dialIndex(36, 72, N)).toBe(1); // 반 칸이면 다음 칸
  expect(dialIndex(5 * 72 + 10, 72, N)).toBe(5);
  expect(dialIndex(-40, 72, N)).toBe(0); // 왼쪽 끝 너머(튕김)
  expect(dialIndex(9 * 72, 72, N)).toBe(N - 1); // 오른쪽 끝 너머
  expect(dialOffset(5, 72)).toBe(360);
  for (let i = 0; i < N; i++) expect(dialIndex(dialOffset(i, 72), 72, N)).toBe(i);
});

test('1.9 · 처음 칸 = 지금 목표 칸 · 목록 밖 값(웹에서 넣은 25분)은 가장 가까운 칸', () => {
  const s = (cur: number) => startIndex(goalChoices(cur).map((c) => c.seconds), cur);
  expect(s(0)).toBe(0);
  expect(s(60 * 60)).toBe(5);
  expect(s(25 * 60)).toBe(2); // 20분과 30분 중 앞
  expect(s(26 * 60)).toBe(3);
  expect(s(5 * 3600)).toBe(N - 1);
});
