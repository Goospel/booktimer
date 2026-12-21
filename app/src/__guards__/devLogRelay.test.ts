import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, resolve } from 'path';

// 개발 로그 중계 정적 가드(설계 2026-12-21-dev-log-background §6 T4) — 운영 번들에 중계가 없고(REQ-10),
// 루트 레이아웃이 맨 먼저 켜며(REQ-11), 중계가 기대는 RN · Metro · Expo 모양이 node_modules에 그대로다(REQ-12).

const APP_SRC = resolve(__dirname, '..');
type Src = { rel: string; text: string };

function sources(dir: string): Src[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [{ rel: relative(APP_SRC, p), text: readFileSync(p, 'utf8') }] : [];
  });
}

const BOOT = join('lib', 'devLogBoot.ts');
const DEV_ONLY = /^\s*if \(__DEV__\) require\('\.\/devLogRelay'\)\.installDevLogRelay\(\);/;

/** 중계를 가리키는 줄 가운데 boot의 `if (__DEV__) require(...)` 꼴이 아닌 것 — 주석 줄은 보지 않는다 */
function relayLeaks(files: Src[]): string[] {
  const out: string[] = [];
  for (const f of files)
    for (const line of f.text.split('\n'))
      if (line.includes("devLogRelay'") && !/^\s*\/\//.test(line) && !(f.rel === BOOT && DEV_ONLY.test(line))) out.push(`${f.rel}: ${line.trim()}`);
  return out;
}

/** 첫 import 줄 */
const firstImport = (text: string) => text.split('\n').find((l) => /^\s*import\b/.test(l))?.trim();
const BOOT_IMPORT = /^import '\.\.\/lib\/devLogBoot';/;

test('중계 REQ-10 · boot만 __DEV__ 안에서 중계를 부른다', () => {
  const all = sources(APP_SRC);
  expect(relayLeaks(all)).toEqual([]);
  expect(all.filter((f) => f.text.includes("devLogRelay'")).map((f) => f.rel)).toEqual([BOOT]);
  // 양성 대조 둘 — __DEV__ 밖에서 가져오면 잡힌다(boot 자리에 심어도)
  for (const planted of ["import { installDevLogRelay } from './devLogRelay';", "require('./devLogRelay').installDevLogRelay();"]) {
    expect([planted, relayLeaks([{ rel: BOOT, text: planted }])]).toEqual([planted, [expect.any(String)]]);
    expect([planted, relayLeaks([{ rel: join('app', '_layout.tsx'), text: planted }])]).toEqual([planted, [expect.any(String)]]);
  }
});

test('중계 REQ-11 · 루트 레이아웃 첫 import가 devLogBoot', () => {
  const layout = readFileSync(join(APP_SRC, 'app', '_layout.tsx'), 'utf8');
  expect(firstImport(layout)).toMatch(BOOT_IMPORT);
  // 양성 대조 — boot import를 둘째 줄로 내리면 잡힌다
  const lines = layout.split('\n');
  const i = lines.findIndex((l) => BOOT_IMPORT.test(l));
  const demoted = [...lines.slice(0, i), ...lines.slice(i + 1)];
  demoted.splice(demoted.findIndex((l) => /^\s*import\b/.test(l)) + 1, 0, lines[i]);
  expect(firstImport(demoted.join('\n'))).not.toMatch(BOOT_IMPORT);
});
