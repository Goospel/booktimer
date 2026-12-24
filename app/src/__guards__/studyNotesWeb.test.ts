import { readFileSync } from 'fs';
import { join, resolve } from 'path';

// 앱 공부 필기는 웹 필기 편집기의 사본을 쓴다(설계 2026-12-21 §4 B · §5.2) — 같은 장을 두 편집기가 고치므로 직렬화가 같아야 한다.
// 사본은 손대지 않는다: 고치고 싶으면 frontend 원본을 고치고 다시 복사한다. 판을 올릴 땐 두 package.json을 한 PR에서 함께 올린다.

const APP_SRC = resolve(__dirname, '..');
const REPO = resolve(APP_SRC, '..', '..');
const COPIES: [string, string][] = [
  [join('frontend', 'src', 'study', 'notes.ts'), join('studyNotes', 'web', 'notes.ts')],
  [join('frontend', 'src', 'study', 'editor', 'pure.ts'), join('studyNotes', 'web', 'pure.ts')],
  [join('frontend', 'src', 'study', 'editor', 'extensions.ts'), join('studyNotes', 'web', 'extensions.ts')],
  [join('frontend', 'src', 'study', 'editor', 'noteImage.ts'), join('studyNotes', 'web', 'noteImage.ts')],
];
const lf = (s: string) => s.replace(/\r\n/g, '\n');

test.each(COPIES)('필기 REQ-04 · 웹 사본 4개는 frontend 원본과 바이트가 같다 — %s', (web, app) => {
  const original = lf(readFileSync(join(REPO, web), 'utf8'));
  expect(original.length).toBeGreaterThan(1000); // 양성 대조 — 빈 파일끼리 같음을 막는다
  expect(lf(readFileSync(join(APP_SRC, app), 'utf8'))).toBe(original);
});

test('필기 REQ-04 · 사본이 실제 원본을 읽는다(pure.ts에 BODY_MAX 리터럴)', () => {
  expect(readFileSync(join(APP_SRC, 'studyNotes', 'web', 'pure.ts'), 'utf8')).toContain('export const BODY_MAX = 8000;');
});

// 직렬화를 정하는 @tiptap/* · marked만 잠근다 — prosemirror-*는 tiptap이 범위로 끄는 옮긴 의존이라 설치 시점마다 패치가 갈린다(§4.1 K)
test('필기 REQ-04 · 앱 잠금의 @tiptap/* · marked 판 = frontend 잠금', () => {
  type Lock = { packages: Record<string, { version?: string }> };
  const pick = (l: Lock) =>
    Object.fromEntries(Object.entries(l.packages).filter(([k]) => /^node_modules\/(?:@tiptap\/[^/]+|marked)$/.test(k)).map(([k, v]) => [k, v.version]));
  const app = pick(JSON.parse(readFileSync(join(APP_SRC, '..', 'package-lock.json'), 'utf8')) as Lock);
  const web = pick(JSON.parse(readFileSync(join(REPO, 'frontend', 'package-lock.json'), 'utf8')) as Lock);
  expect(Object.keys(app).length).toBeGreaterThanOrEqual(7); // 양성 대조 — 비교한 항목이 있다
  for (const [k, v] of Object.entries(app)) expect([k, v]).toEqual([k, web[k]]);
  expect(app['node_modules/marked']).toBe('17.0.6');
});
