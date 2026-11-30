import { readFileSync } from 'fs';
import { join } from 'path';

import { palette } from '../src/theme/tokens';

// 시각 보충 §5.3 · REQ-60 — 위젯 함수는 import를 못 써 배경 색을 리터럴로 적는다. 그 값이 토큰 집합 안에 있는지 본다.
// LA는 배경을 칠하지 않으니 색 리터럴이 0개가 정상이다.

const HEX = /#[0-9A-Fa-f]{6}\b/g;
// 개편 U8 — 새 palette 두 판만(옛 color · night 몫은 뺐다). 새 color는 DynamicColorIOS 객체라 읽지 않는다
const TOKENS = new Set([...Object.values(palette.light), ...Object.values(palette.dark)].map((v) => v.toUpperCase()));

const read = (name: string) => readFileSync(join(__dirname, name), 'utf8');
const literals = (text: string) => (text.match(HEX) ?? []).map((v) => v.toUpperCase());
const outside = (text: string) => literals(text).filter((v) => !TOKENS.has(v));

test('REQ-60 · 위젯·LA 파일의 색 리터럴은 토큰 값 집합 안에 있다', () => {
  expect(outside(read('ReadingWidget.tsx'))).toEqual([]);
  expect(literals(read('ReadingActivity.tsx'))).toEqual([]);
});

test("REQ-60 · 탐지기는 토큰 밖 색('#123456')을 심은 문자열을 잡고, 실제 위젯 파일에서 색 리터럴을 2개 이상 읽는다", () => {
  expect(outside(`containerBackground('#123456', 'widget')`)).toEqual(['#123456']);
  expect(literals(read('ReadingWidget.tsx')).length).toBeGreaterThanOrEqual(2);
});

// ── UI 개편 U8 ──
// REQ-465 · 언어 1.13 WG2 · LA4 — 진행은 달력 표식(꽉 찬 점 · 빈 원)과 다른 모양(막대)이고, LA엔 상태 점이 없다 · 공부 아이콘은 학사모(사용자 11-19)
// 진행 막대 = 위젯 파일의 `const bar =` 문장(다음 `;`까지) — 그 안에 RoundedRectangle이 있고 Circle이 없으며, 위젯이 {bar}를 그린다
const barOf = (src: string) => {
  const at = src.indexOf('const bar =');
  return at < 0 ? '' : src.slice(at, src.indexOf(';', at));
};
const barOk = (src: string) => {
  const bar = barOf(src);
  return bar.includes('<RoundedRectangle') && !bar.includes('<Circle') && src.includes('{bar}');
};
test('REQ-465 · 작은 위젯 진행 막대는 Circle이 아니다 — RoundedRectangle 칸(심은 견본은 잡힌다)', () => {
  const src = read('ReadingWidget.tsx');
  expect(barOk(src)).toBe(true);
  expect(barOk(src.replace(/<RoundedRectangle/g, '<Circle'))).toBe(false); // 점(●○)으로 그림
  expect(barOk(src.replace('{bar}', '{null}'))).toBe(false); // 막대를 만들고 안 그림
  expect(barOk(src.replace('const bar =', 'const bars ='))).toBe(false); // 막대 문장이 없다
});
test('REQ-443 · 옛 값(segments 없음 — 로그아웃 · 옛 JS)은 막대를 그리지 않는다(심은 견본은 잡힌다)', () => {
  const OLD = 'props.segments === undefined ? null';
  const oldOk = (s: string) => barOf(s).includes(OLD);
  const src = read('ReadingWidget.tsx');
  expect(oldOk(src)).toBe(true);
  expect(oldOk(src.replace(OLD + ' : (', '('))).toBe(false); // 분기를 지워 늘 그림
});

const laOk = (src: string) => !src.includes('circle.fill') && !src.includes('pencil.line') && src.includes("'graduationcap'") && src.includes("'book.closed'");
test('REQ-465 · LA에 상태 점(circle.fill) 0 · 공부 아이콘은 graduationcap(연필 0 — 심은 견본은 잡힌다)', () => {
  const src = read('ReadingActivity.tsx');
  expect(laOk(src)).toBe(true);
  expect(laOk(`${src}\n<Image systemName="circle.fill" />`)).toBe(false);
  expect(laOk(src.replace("'graduationcap'", "'pencil.line'"))).toBe(false);
});
