import { readdirSync, readFileSync, statSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, relative, resolve } from 'path';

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
const DEV_ONLY = /^\s*if \(__DEV__\) require\('\.\/devLogRelay'\)\.installDevLogRelay\(\);\s*(\/\/.*)?$/; // 줄 끝까지 — 뒤에 붙인 재수출도 잡는다
const REF = /devLogRelay(\.tsx?)?['"`]/; // 따옴표 종류와 무관하게 중계 모듈을 가리키는 글

/** 중계를 가리키는 줄 가운데 boot의 `if (__DEV__) require(...)` 꼴이 아닌 것 — 주석 줄은 보지 않는다 */
function relayLeaks(files: Src[]): string[] {
  const out: string[] = [];
  for (const f of files)
    for (const line of f.text.split('\n'))
      if (REF.test(line) && !/^\s*\/\//.test(line) && !(f.rel === BOOT && DEV_ONLY.test(line))) out.push(`${f.rel}: ${line.trim()}`);
  return out;
}

/** 첫 import 줄 */
const firstImport = (text: string) => text.split('\n').find((l) => /^\s*import\b/.test(l))?.trim();
const BOOT_IMPORT = /^import '\.\.\/lib\/devLogBoot';/;

test('중계 REQ-10 · boot만 __DEV__ 안에서 중계를 부른다', () => {
  const all = sources(APP_SRC);
  expect(relayLeaks(all)).toEqual([]);
  expect(all.filter((f) => REF.test(f.text)).map((f) => f.rel)).toEqual([BOOT]);
  // 양성 대조 넷 — __DEV__ 밖에서 가져오면 잡힌다(boot 자리에 심어도)
  // 큰따옴표 import(앱엔 prettier가 없어 따옴표가 정규화되지 않는다) · boot 줄 뒤에 붙인 재수출도
  for (const planted of [
    "import { installDevLogRelay } from './devLogRelay';",
    "require('./devLogRelay').installDevLogRelay();",
    'import { installDevLogRelay } from "../lib/devLogRelay";',
    "if (__DEV__) require('./devLogRelay').installDevLogRelay(); export * from './devLogRelay';",
  ]) {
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

// REQ-12 — 중계가 기대는 설치된 모양(설계 §3.1 · §6 T4-3). 처음부터 초록이 정상이다 — 업그레이드로 바뀌면 깨져 중계를 다시 볼 때를 알린다.
// 실행 중 동작은 기기 확인(U-628 · U-629)이 잰다. 경로는 node 해석(createRequire)으로 찾는다 — expo가 쓰는 @expo/cli를 읽게 expo 폴더 기준.
const nodeRequire = createRequire(join(APP_SRC, '..', 'package.json'));
const pkgDir = (name: string, from?: string) =>
  dirname(nodeRequire.resolve(`${name}/package.json`, from ? { paths: [from] } : undefined));
const RN = pkgDir('react-native');
const EXPO_CLI = pkgDir('@expo/cli', pkgDir('expo'));
const SHAPES: [string, string[]][] = [
  [join(RN, 'Libraries', 'Core', 'setUpDeveloperTools.js'), ["require('../Utilities/HMRClient').default", 'HMRClient.log(level, args);']],
  [join(RN, 'src', 'unstable-internals-do-not-use.js'), ["return require('../Libraries/Utilities/HMRClient').default;", 'get getDevServer() {']],
  [join(RN, 'Libraries', 'Core', 'Devtools', 'getDevServer.js'), ['bundleLoadedFromServer: _cachedDevServerURL !== null']],
  [join(pkgDir('metro'), 'src', 'HmrServer.js'), ['case "heartbeat":', 'sendFn(String(message));', 'case "log":']],
  [
    join(EXPO_CLI, 'build', 'src', 'start', 'server', 'metro', 'runServer-fork.js'),
    ["'/hot': (0, _createWebsocketServer().default)({", 'websocketServer: hmrServer', 'require("@expo/metro/metro/HmrServer")'],
  ],
  [
    join(EXPO_CLI, 'build', 'src', 'start', 'server', 'metro', 'MetroTerminalReporter.js'),
    ['return body.length === 1 && (', 'const data = applyConsoleFormatting(evt.data);', '(0, _util().format)(...data)'],
  ],
];

/** 파일마다 없는 스니펫 */
const missingShapes = (shapes: [string, string[]][]) =>
  shapes.flatMap(([file, snippets]) => {
    const text = readFileSync(file, 'utf8');
    return snippets.filter((s) => !text.includes(s)).map((s) => `${relative(join(APP_SRC, '..'), file)}: ${s}`);
  });

test('중계 REQ-12 · RN · Metro · Expo 모양 여섯 군데', () => {
  expect(SHAPES).toHaveLength(6);
  expect(SHAPES.flatMap(([, s]) => s)).toHaveLength(14);
  expect(missingShapes(SHAPES)).toEqual([]);
});
