import config from './app.config';
import type { ExpoConfig } from 'expo/config';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { DEV_BUNDLE_ID, GOOGLE_IOS_CLIENT_ID as KEYS_GOOGLE_CLIENT_ID, GOOGLE_IOS_URL_SCHEME, GOOGLE_REDIRECT_URI, kakaoKeyFor } from './src/lib/auth/keys';
import { palette } from './src/theme/tokens';

// 콘솔 값(개발 변형 §18 — 비밀 아님). 구글 칸은 클라이언트 ID에서 계산한다 — 손으로 옮긴 값이 아니다(PR-L 설계 REQ-166)
const GOOGLE_IOS_CLIENT_ID = '20889772436-j1vun6jjup350gg3l26igcc0421tanph.apps.googleusercontent.com';
const GOOGLE_SCHEME = 'com.googleusercontent.apps.' + GOOGLE_IOS_CLIENT_ID.replace('.apps.googleusercontent.com', '');
const KAKAO = { prod: '0fb70962dd03100ad2d0efa10c947c31', dev: 'bfbfa22db12bfb12770dbac22e8215b0' };

/** 그 이름의 [이름, 옵션] 플러그인들의 옵션 목록(중복이면 둘 이상). */
function pluginProps(c: ExpoConfig, name: string): unknown[] {
  return (c.plugins ?? []).filter((p) => Array.isArray(p) && p[0] === name).map((p) => (p as [string, unknown])[1]);
}
const kakaoKey = (c: ExpoConfig) =>
  (pluginProps(c, '@react-native-kakao/core')[0] as { nativeAppKey?: string } | undefined)?.nativeAppKey;

// 네이티브 설정 지킴 테스트 — REQ-45 · 69 · 161은 스켈레톤 지킴(PR-E — 처음부터 통과, 돌연변이로 실패를 한 번 보였다).
// REQ-103 · 158 · 159 · 166~171은 PR-L(Red → Green, 돌연변이 ⓐ~ⓓ).

/** 설정 객체 안에서 그 키가 나오는 횟수(중첩 전부). */
function countKey(node: unknown, key: string): number {
  if (node === null || typeof node !== 'object') return 0;
  return Object.entries(node).reduce((n, [k, v]) => n + (k === key ? 1 : 0) + countKey(v, key), 0);
}

test('REQ-45 · iOS 수출 규정 답은 ios.config 한 곳에만 false로 있다', () => {
  expect(config.ios?.config?.usesNonExemptEncryption).toBe(false);
  expect(countKey(config, 'usesNonExemptEncryption')).toBe(1);
  expect(countKey(config, 'ITSAppUsesNonExemptEncryption')).toBe(0);
});

test('REQ-69 · runtimeVersion은 appVersion 정책 객체다', () => {
  expect(config.runtimeVersion).toEqual({ policy: 'appVersion' });
});

/** APP_VARIANT를 바꿔 설정 파일을 새로 평가한다 — 모듈 맨 위에서 env를 읽으므로 isolateModules로 다시 싣는다. */
function configWith(variant: string | undefined): ExpoConfig {
  const saved = process.env.APP_VARIANT;
  if (variant === undefined) delete process.env.APP_VARIANT;
  else process.env.APP_VARIANT = variant;
  try {
    let loaded!: ExpoConfig;
    jest.isolateModules(() => {
      loaded = require('./app.config').default;
    });
    return loaded;
  } finally {
    if (saved === undefined) delete process.env.APP_VARIANT;
    else process.env.APP_VARIANT = saved;
  }
}

test('REQ-158 · 개발 변형은 이름 · 앱 스킴 · 번들 ID · 카카오 네이티브 앱 키만 바꾸고 나머지 설정은 production과 같다', () => {
  const prod = configWith(undefined);
  const dev = configWith('development');
  expect(dev.name).toBe('Hootnote 개발');
  expect((dev.scheme as string[])[0]).toBe('booktimer-dev');
  expect(dev.ios?.bundleIdentifier).toBe('com.goospel.chaeksaenggeul.dev');
  expect(kakaoKey(dev)).toBe(KAKAO.dev);
  // 바뀌어도 되는 칸 = 이름(과 같은 값인 CFBundleName — REQ-192) · 앱 스킴(첫 칸) · 번들 ID · 카카오 키 한 칸(개발 변형 §4.7). 구글 역순 스킴(둘째 칸)은 같아야 한다.
  // 플러그인 · 권한 문구 · version · runtimeVersion · updates · 위젯 설정이 갈라지면 개발 빌드가 TF 바이너리의 예행이 아니게 된다
  const rest = (c: ExpoConfig) => ({
    ...c,
    name: null,
    scheme: (c.scheme as string[]).slice(1),
    ios: { ...c.ios, bundleIdentifier: null, infoPlist: { ...c.ios?.infoPlist, CFBundleName: null } },
    plugins: c.plugins?.map((p) =>
      Array.isArray(p) && p[0] === '@react-native-kakao/core' ? [p[0], { ...(p[1] as object), nativeAppKey: null }] : p,
    ),
  });
  expect(rest(dev)).toEqual(rest(prod));
});

test('REQ-159 · APP_VARIANT가 정확히 development가 아니면 production 값이다', () => {
  for (const v of [undefined, '', 'production', 'preview', 'dev', 'Development']) {
    const c = configWith(v);
    expect([v, c.name, c.ios?.infoPlist?.CFBundleName, (c.scheme as string[])[0], c.ios?.bundleIdentifier, kakaoKey(c)]).toEqual([
      v,
      'Hootnote',
      'Hootnote',
      'booktimer',
      'com.goospel.chaeksaenggeul',
      KAKAO.prod,
    ]);
  }
});

test('REQ-103 · iPad를 지원하고 전체 화면을 강제하지 않으며 iPhone은 세로다', () => {
  // iPad 네 방향(UISupportedInterfaceOrientations~ipad)은 손으로 적지 않는다 — Expo 기본 플러그인 withRequiresFullScreen이
  // supportsTablet && !requireFullScreen일 때 쓴다(@expo/config-plugins RequiresFullScreen.js:62-78). 평가값은 U-95(introspect)가 본다
  const c = configWith(undefined);
  expect(c.ios?.supportsTablet).toBe(true);
  expect(c.ios?.requireFullScreen).not.toBe(true); // 화면 분할(멀티태스킹) · 네 방향의 조건
  expect(c.orientation).toBe('portrait');
});

test('REQ-188 · REQ-192 · REQ-634 · PiP REQ-16 · version은 1.3.5이고 지문 잠금 파일의 version과 같다', () => {
  expect(configWith(undefined).version).toBe('1.3.5');
  expect(require('./fingerprint.lock.json').version).toBe('1.3.5');
});

// ── 여백 말로 쓰기 1단계 네이티브(U1b · 1.3.1) ──
type MicProps = { microphonePermission?: unknown; speechRecognitionPermission?: unknown };
/** 마이크 · 음성 인식 문구가 어긋난 곳 — 실제 · 심은 설정이 같은 함수를 지난다. */
function micCopyProblems(c: ExpoConfig): string[] {
  const cam = pluginProps(c, 'expo-camera') as MicProps[];
  const sr = pluginProps(c, 'expo-speech-recognition') as MicProps[];
  if (cam.length !== 1 || sr.length !== 1) return [`plugins camera=${cam.length} speech=${sr.length}`];
  const korean = (s: unknown) => typeof s === 'string' && /[가-힣]/.test(s);
  const out: string[] = [];
  if (!korean(cam[0].microphonePermission)) out.push('camera mic');
  if (cam[0].microphonePermission !== sr[0].microphonePermission) out.push('mic differs');
  if (!korean(sr[0].speechRecognitionPermission)) out.push('speech');
  if ((c.plugins ?? []).some((p) => Array.isArray(p) && (p[1] as MicProps | undefined)?.microphonePermission === false)) out.push('mic false');
  return out;
}

test('REQ-500 · 마이크 문구는 expo-camera와 expo-speech-recognition이 같은 한국어 상수이고 false(지우기)가 없다 · 음성 인식 문구가 있다 · 두 변형이 같다(옛 꼴 — 카메라 false는 잡힌다)', () => {
  // expo-camera의 false가 배열 앞이면 withMod가 그 동작을 마지막에 돌려 뒤 플러그인의 마이크 문구까지 지운다(2026-11-23 스파이크) — 권한을 묻는 순간 앱이 꺼진다
  for (const v of [undefined, 'development']) expect([v, micCopyProblems(configWith(v))]).toEqual([v, []]);
  expect(pluginProps(configWith('development'), 'expo-speech-recognition')).toEqual(pluginProps(configWith(undefined), 'expo-speech-recognition'));
  const c = configWith(undefined);
  const planted: ExpoConfig = {
    ...c,
    plugins: c.plugins?.map((p) => (Array.isArray(p) && p[0] === 'expo-camera' ? [p[0], { ...(p[1] as object), microphonePermission: false }] : p)),
  };
  expect(micCopyProblems(planted)).toEqual(['camera mic', 'mic differs', 'mic false']);
  // 셋째 플러그인의 false도 같은 함정이다(설계 15.3 (라) expo-audio — 리뷰 반영)
  expect(micCopyProblems({ ...c, plugins: [['expo-audio', { microphonePermission: false }], ...(c.plugins ?? [])] })).toEqual(['mic false']);
});

test('REQ-501 · expo-speech-recognition은 정확 버전 58.0.1이고 잠금 파일에 한 벌이다', () => {
  const n = 'expo-speech-recognition';
  const pkg = require('./package.json');
  const lock = require('./package-lock.json');
  expect(pkg.dependencies[n]).toBe('58.0.1'); // ^ · ~ 없음 — 올릴 때 설계(여백 말로 쓰기 V1)와 함께 고친다
  expect(lock.packages[`node_modules/${n}`]?.version).toBe('58.0.1');
  const copies = Object.keys(lock.packages).filter((k) => k === `node_modules/${n}` || k.endsWith(`/node_modules/${n}`));
  expect(copies).toEqual([`node_modules/${n}`]);
});

// ── 앱 UI 개편 네이티브 묶음(U1 · 1.3.0) ──
test("REQ-441 · iOS 최소 버전은 ios.deploymentTarget '26.0' 한 곳이고 두 변형이 같다", () => {
  // 위젯 확장도 이 값을 읽는다(expo-widgets withIosWidgets.js — config.ios?.deploymentTarget ?? '16.4')
  for (const v of [undefined, 'development']) {
    const c = configWith(v);
    expect([v, c.ios?.deploymentTarget, countKey(c, 'deploymentTarget')]).toEqual([v, '26.0', 1]);
  }
});

test('REQ-431 · userInterfaceStyle은 automatic이고 스플래시에 dark가 있다', () => {
  // 다크 스플래시는 Info.plist UIUserInterfaceStyle을 Automatic으로 바꾼다(withIosSplashInfoPlist) — 둘이 갈리면 경고 · 라이트 고정이 깨진다
  for (const v of [undefined, 'development']) {
    const c = configWith(v);
    const splash = pluginProps(c, 'expo-splash-screen') as { dark?: unknown }[];
    expect([v, c.userInterfaceStyle, countKey(c, 'userInterfaceStyle'), splash.length, splash[0]?.dark !== undefined]).toEqual([v, 'automatic', 1, 1, true]);
  }
});

const UI_NATIVE = [
  'expo-haptics', 'expo-image', 'expo-symbols', 'react-native-svg', 'react-native-reanimated', 'react-native-worklets',
  'react-native-gesture-handler', '@react-native-masked-view/masked-view',
];
/** 개편 네이티브 중 직접 의존성 칸이 expo 권장 버전과 다른(빠진 것 포함) 이름 — 실제 · 심은 값이 같은 함수를 지난다. */
function offRecommended(deps: Record<string, string>, bundled: Record<string, string>): string[] {
  // 기준 버전의 정확 고정도 허용 — 범위(~)면 npx expo install이 사전 빌드 기호가 안 맞는 새 패치를 깐다(2026-11-23 D0)
  return UI_NATIVE.filter((n) => bundled[n] === undefined || (deps[n] !== bundled[n] && deps[n] !== bundled[n].replace(/^[~^]/, '')));
}

test('REQ-468 · 개편 네이티브 여덟은 직접 의존성이고 expo 권장 버전(bundledNativeModules)과 같다 — 버전 하나를 바꾼 견본은 잡힌다', () => {
  const deps: Record<string, string> = require('./package.json').dependencies;
  const bundled: Record<string, string> = require('expo/bundledNativeModules.json');
  expect(offRecommended(deps, bundled)).toEqual([]);
  expect(offRecommended({ ...deps, 'react-native-svg': '15.15.0' }, bundled)).toEqual(['react-native-svg']);
  const { 'expo-image': _gone, ...without } = deps;
  expect(offRecommended(without, bundled)).toEqual(['expo-image']);
});

/** node_modules 안에서 prebuilds/output(사전 빌드 xcframework)을 가진 패키지 이름. */
function prebuiltPackages(): string[] {
  const root = join(__dirname, 'node_modules');
  if (!existsSync(root)) return [];
  const names = readdirSync(root).flatMap((d) => (d.startsWith('@') ? readdirSync(join(root, d)).map((s) => `${d}/${s}`) : [d]));
  return names.filter((n) => existsSync(join(root, n, 'prebuilds/output')));
}
type Lock = { packages: Record<string, { version?: string; dependencies?: Record<string, string> }> };
/** 잠긴 버전이 기준(bundledNativeModules, 없으면 그것을 의존하는 패키지의 범위)의 ~ ^ 뗀 값과 다른 이름 — 실제 · 견본이 같은 함수를 지난다. */
function prebuildDrift(lock: Lock, bundled: Record<string, string>, names: string[]): string[] {
  const requiredBy = (n: string) => Object.values(lock.packages).find((p) => p.dependencies?.[n])?.dependencies?.[n];
  return names.filter((n) => {
    const want = (bundled[n] ?? requiredBy(n))?.replace(/^[~^]/, '');
    return want === undefined || lock.packages[`node_modules/${n}`]?.version !== want;
  });
}

test('REQ-468 · 사전 빌드 xcframework는 같은 SDK 묶음끼리만 기호가 맞는다(dyld Symbol missing — 2026-11-23 D0) — 사전 빌드 패키지 · expo-haptics · expo-image · expo-symbols는 잠긴 버전이 권장 기준 버전과 정확히 같다', () => {
  // expo-image 58.0.18 사전 빌드가 expo-modules-core 58.0.26에 없는 _classTypes를 참조해 개발 빌드가 시작 직후 꺼졌다
  const lock: Lock = require('./package-lock.json');
  const bundled: Record<string, string> = require('expo/bundledNativeModules.json');
  const prebuilt = prebuiltPackages();
  // node_modules가 없으면 목록이 비어 조용히 통과한다 — 지금 있는 다섯을 하한으로 못 박는다
  expect(prebuilt).toEqual(expect.arrayContaining(['expo-camera', 'expo-file-system', 'expo-font', 'expo-image', 'expo-modules-core']));
  const names = [...new Set([...prebuilt, 'expo-haptics', 'expo-image', 'expo-symbols'])];
  expect(prebuildDrift(lock, bundled, names)).toEqual([]);
  const planted: Lock = { packages: { ...lock.packages, 'node_modules/expo-image': { ...lock.packages['node_modules/expo-image'], version: '58.0.18' } } };
  expect(prebuildDrift(planted, bundled, names)).toEqual(['expo-image']);
});

const PLEX_FILES = [
  './assets/fonts/IBMPlexSansKR-Regular.otf',
  './assets/fonts/IBMPlexSansKR-Medium.otf',
  './assets/fonts/IBMPlexSansKR-SemiBold.otf',
  './assets/fonts/IBMPlexMono-Medium.otf',
];

test('REQ-470 · expo-font 플러그인은 Plex OTF 넷만 싣고 파일과 IBM 라이선스 원문이 있다', () => {
  for (const v of [undefined, 'development']) {
    const c = configWith(v);
    expect([v, pluginProps(c, 'expo-font'), (c.plugins ?? []).includes('expo-font')]).toEqual([v, [{ fonts: PLEX_FILES }], false]);
  }
  for (const p of PLEX_FILES) expect([p, existsSync(join(__dirname, p))]).toEqual([p, true]);
  const license = readFileSync(join(__dirname, 'assets/fonts/LICENSE-IBM-Plex.txt'), 'utf8');
  expect([license.includes('SIL Open Font License'), license.includes('Plex')]).toEqual([true, true]);
});

test('REQ-192 · 두 변형 모두 ios.infoPlist.CFBundleName이 그 변형의 이름이고 Apple 한도 15자 이하다', () => {
  // 한글 name은 Expo sanitizedName에서 'app'이 되어 CFBundleName = $(PRODUCT_NAME) = app → 구글 로그인 시스템 창에 「app」(2026-10-29)
  for (const [v, name] of [[undefined, 'Hootnote'], ['development', 'Hootnote 개발']] as const) {
    const c = configWith(v);
    expect([v, c.name, c.ios?.infoPlist?.CFBundleName]).toEqual([v, name, name]);
    expect([...name].length).toBeLessThanOrEqual(15);
  }
});

test('두 변형 모두 사진 보관함 목적 문구가 있다 — expo-image가 Photos를 참조해 없으면 ITMS-90683으로 업로드가 반려된다(1.3.2 (4))', () => {
  // 양성 대조: 이유가 된 참조가 실제로 설치본에 있다 — 사라지면 이 문구를 뺄지 다시 본다
  const loader = readFileSync(join(__dirname, 'node_modules/expo-image/ios/Loaders/PhotoLibraryAssetLoader.swift'), 'utf8');
  expect(loader).toContain('PHPhotoLibrary');
  for (const v of [undefined, 'development'] as const) {
    expect([v, configWith(v).ios?.infoPlist?.NSPhotoLibraryUsageDescription]).toEqual([v, '사진 보관함에 있는 사진을 화면에 보여 줄 때만 사용해요']);
  }
});

test('REQ-188 · 위젯은 ReadingWidget 하나 · 작은 · 큰 두 크기 · 설명 「오늘 읽은 시간과 읽은 날」이고 두 변형이 같다', () => {
  // 위젯 옵션은 네이티브 문자열(갤러리 이름 · 설명 · 크기 목록)이라 바꾸면 빌드다 — 옵션 객체 전체를 잠근다(위젯 확장 설계 §5.8)
  const widget = {
    enablePushNotifications: false,
    frequentUpdates: false,
    widgets: [
      {
        name: 'ReadingWidget',
        displayName: 'Hootnote',
        description: '오늘 읽은 시간과 읽은 날',
        ios: { supportedFamilies: ['systemSmall', 'systemLarge'] },
      },
    ],
  };
  for (const v of [undefined, 'development']) {
    expect([v, pluginProps(configWith(v), 'expo-widgets')]).toEqual([v, [widget]]);
  }
});

test('REQ-166 · 스킴은 [앱 스킴, 구글 역순 클라이언트 ID] 두 칸이고 앱 스킴이 맨 앞이다', () => {
  expect(configWith(undefined).scheme).toEqual(['booktimer', GOOGLE_SCHEME]);
  expect(configWith('development').scheme).toEqual(['booktimer-dev', GOOGLE_SCHEME]);
});

test('REQ-167 · 카카오 플러그인은 한 번만 있고 변형별 네이티브 앱 키와 ios.handleKakaoOpenUrl true를 갖는다', () => {
  // ios를 빼면 플러그인이 iOS에 아무것도 쓰지 않는다(플러그인 원문) — 정확히 같은 객체로 잠근다(android 키도 0)
  expect(pluginProps(configWith(undefined), '@react-native-kakao/core')).toEqual([
    { nativeAppKey: KAKAO.prod, ios: { handleKakaoOpenUrl: true } },
  ]);
  expect(pluginProps(configWith('development'), '@react-native-kakao/core')).toEqual([
    { nativeAppKey: KAKAO.dev, ios: { handleKakaoOpenUrl: true } },
  ]);
});

test('REQ-168 · 카카오 두 패키지는 같은 정확 버전 3.x이고 expo-font · expo-asset · expo-application은 정확 핀이며 핵심 네이티브 패키지는 잠금 파일에 한 벌씩이다', () => {
  const pkg = require('./package.json');
  const lock = require('./package-lock.json');
  const core = pkg.dependencies['@react-native-kakao/core'];
  expect(core).toBe('3.0.0'); // ^ · ~ 없음 — npm latest 태그는 2.x다. 3.0.0 선택은 설계 판단 2 — 올릴 때 설계와 함께 고친다
  expect(pkg.dependencies['@react-native-kakao/user']).toBe(core); // user peer가 core를 정확히 요구한다
  // haptics · image · symbols: ~ 범위가 사전 빌드 표류(dyld Symbol missing — 2026-11-23 D0)를 냈다 — 정확 핀으로 잠근다
  for (const n of ['expo-font', 'expo-asset', 'expo-application', 'expo-haptics', 'expo-image', 'expo-symbols']) {
    expect([n, pkg.dependencies[n]]).toEqual([n, expect.stringMatching(/^\d+\.\d+\.\d+$/)]);
    expect([n, lock.packages[`node_modules/${n}`]?.version]).toEqual([n, pkg.dependencies[n]]);
  }
  for (const n of ['expo-font', 'expo-asset', 'expo-modules-core', 'expo-constants', 'expo-linking', 'expo-application', 'react-native',
    'expo-image', 'expo-camera', 'expo-file-system', 'expo-modules-jsi', 'expo-haptics', 'expo-symbols']) { // 사전 빌드 모듈은 중첩 사본도 표류다
    const copies = Object.keys(lock.packages).filter((k) => k === `node_modules/${n}` || k.endsWith(`/node_modules/${n}`));
    expect([n, copies]).toEqual([n, [`node_modules/${n}`]]);
  }
});

// ── 앱 로그인 값(PR-P ③ — REQ-173). keys.ts는 설정이 import하지 않는다(지문 원천이 되지 않게) — 값을 따로 적고 여기서 대조한다 ──
test('REQ-173 · 카카오 JS 키는 바이너리 번들 ID로 고르고 두 변형 설정의 플러그인 키와 같다', () => {
  for (const v of [undefined, 'development']) {
    const c = configWith(v);
    expect([v, kakaoKeyFor(c.ios?.bundleIdentifier ?? null)]).toEqual([v, kakaoKey(c)]);
  }
  expect(kakaoKey(configWith('development'))).not.toBe(kakaoKey(configWith(undefined))); // 두 키가 같으면 위 대조가 공허하다
  expect(kakaoKeyFor(null)).toBe(kakaoKey(configWith(undefined))); // 못 읽으면 운영 키
  expect(kakaoKeyFor(DEV_BUNDLE_ID + '.x')).toBe(kakaoKey(configWith(undefined))); // 접두만 같은 번들은 개발이 아니다
});

test('REQ-173 · 구글 redirectUri는 설정 스킴 둘째 칸(역순 클라이언트 ID) + :/oauthredirect다', () => {
  for (const v of [undefined, 'development']) {
    const scheme = configWith(v).scheme as string[];
    expect([v, GOOGLE_IOS_URL_SCHEME, GOOGLE_REDIRECT_URI]).toEqual([v, scheme[1], `${scheme[1]}:/oauthredirect`]);
  }
  expect(KEYS_GOOGLE_CLIENT_ID).toBe(GOOGLE_IOS_CLIENT_ID);
  expect(GOOGLE_REDIRECT_URI).toBe(`${GOOGLE_SCHEME}:/oauthredirect`);
});

test('REQ-445 · REQ-469 · 스플래시는 그림 그대로 — 라이트 바탕 · 루트 바탕 = palette.light.bg · 다크 = splash-owl-dark.png + palette.dark.bg', () => {
  // 옛 REQ-169(종이색 · dark 없음)를 개편 배색으로 바꿨다(사용자 결정 2026-11-20 질문 3 (가)). 다크 루트 바탕은 런타임 SystemUI(U2a)
  const c = configWith(undefined);
  expect(pluginProps(c, 'expo-splash-screen')).toEqual([
    {
      image: './assets/splash-owl.png',
      imageWidth: 180,
      resizeMode: 'contain',
      backgroundColor: palette.light.bg,
      dark: { image: './assets/splash-owl-dark.png', backgroundColor: palette.dark.bg },
    },
  ]);
  expect(c.backgroundColor).toBe(palette.light.bg);
  expect(c.plugins).toContain('expo-system-ui');
  expect(existsSync(join(__dirname, 'assets/splash-owl-dark.png'))).toBe(true);
});

test('REQ-170 · ios.icon은 light · dark · tinted 세 PNG를 가리키고 그 파일이 있다', () => {
  const icon = configWith(undefined).ios?.icon;
  expect(icon).toEqual({ light: './assets/icon-ios-light.png', dark: './assets/icon-ios-dark.png', tinted: './assets/icon-ios-tinted.png' });
  for (const p of Object.values(icon as Record<string, string>)) expect([p, existsSync(join(__dirname, p))]).toEqual([p, true]);
});

test('REQ-171 · 키 명령 모듈 이름이 JS · Swift · 모듈 설정 · podspec에서 같고 Swift · podspec 줄끝이 LF다', () => {
  const dir = join(__dirname, 'modules/key-commands');
  const swift = readFileSync(join(dir, 'ios/KeyCommandsModule.swift'));
  const podspec = readFileSync(join(dir, 'ios/KeyCommands.podspec'));
  const ts = readFileSync(join(dir, 'index.ts'), 'utf8');
  expect(JSON.parse(readFileSync(join(dir, 'expo-module.config.json'), 'utf8'))).toEqual({
    platforms: ['apple'],
    apple: { modules: ['KeyCommandsModule'] },
  });
  for (const lit of [
    'public final class KeyCommandsModule: Module',
    'Name("KeyCommands")',
    'Events("onMeasureShortcut")',
    'AsyncFunction("setEnabled")',
    'sendEvent("onMeasureShortcut")',
    // 격리 리터럴 — runOnQueue(.main)을 빼도 컴파일은 되지만 첫 setEnabled에서 assumeIsolated가 앱을 떨어뜨린다(리뷰 반영)
    '}.runOnQueue(.main)',
    '@MainActor private func apply',
    '@MainActor fileprivate func fire()',
  ]) {
    expect([lit, swift.toString('utf8').includes(lit)]).toEqual([lit, true]);
  }
  // reload 뒤 정리 — OnDestroy는 Hermes finalizer 스레드에서 돌 수 있어 main 홉이 먼저다(빼면 assumeIsolated 트랩). 약한 캡처면 그때 self가 nil이라 옛 명령이 남는다(재리뷰 반영)
  expect(swift.toString('utf8')).toMatch(/OnDestroy \{\s*DispatchQueue\.main\.async \{\s*MainActor\.assumeIsolated \{ self\.apply\(false\) \}/); // 텍스트 검사 — 동작은 G1 · U-96, 음성 판정 전용
  // 꺼진 모듈은 이벤트를 내지 않는다 — guard가 sendEvent보다 먼저여야 남은 옛 명령이 새 모듈의 fire()를 불러도 조용하다(재리뷰 반영)
  expect(swift.toString('utf8')).toMatch(/fileprivate func fire\(\) \{\s*guard host != nil else \{ return \}\s*sendEvent\("onMeasureShortcut"\)/); // 텍스트 검사 — 동작은 G1 · U-96, 음성 판정 전용
  expect(swift.toString('utf8').includes('[weak self]')).toBe(false);
  expect(swift.toString('utf8').split('MainActor.assumeIsolated').length - 1).toBe(2); // OnDestroy · setEnabled
  for (const lit of ["requireOptionalNativeModule<KeyCommandsNative>('KeyCommands')", "'onMeasureShortcut'", 'setEnabled(']) {
    expect([lit, ts.includes(lit)]).toEqual([lit, true]);
  }
  expect(podspec.toString('utf8')).toMatch(/s\.name\s*=\s*'KeyCommands'/);
  expect(podspec.toString('utf8')).toMatch(/s\.swift_version\s*=\s*'5\.9'/);
  // ios/ 폴더는 지문 dir 원천(바이트째) — CR 바이트가 있으면 Windows 로컬 지문이 CI와 갈린다
  expect([swift.includes(0x0d), podspec.includes(0x0d)]).toEqual([false, false]);
});

// ── 긴 글 서식 모듈(maxlength-style · 1.3.4) — RN이 maxLength로 잘라 빈 칸에 넣는 글(M2)에 칸 서식을 입힌다 ──
test('REQ-632 · maxlength-style 모듈 이름 · 설정 · podspec이 같고 ios/ 줄끝이 LF이며 좁은 조건 · fail-open · 감싸기 꼴 리터럴이 있다', () => {
  const dir = join(__dirname, 'modules/maxlength-style');
  const swift = readFileSync(join(dir, 'ios/MaxLengthStyleModule.swift'));
  const podspec = readFileSync(join(dir, 'ios/MaxLengthStyle.podspec'));
  const src = swift.toString('utf8');
  expect(JSON.parse(readFileSync(join(dir, 'expo-module.config.json'), 'utf8'))).toEqual({
    platforms: ['apple'],
    apple: { modules: ['MaxLengthStyleModule'] },
  });
  for (const lit of [
    'public final class MaxLengthStyleModule: Module',
    'Name("MaxLengthStyle")',
    'guard !installed else { return }', // reload로 OnCreate가 다시 와도 한 번만 감싼다
    'NSClassFromString("RCTUITextView")', // fail-open — 이름이 없으면 아무것도 안 한다
    'NSSelectorFromString("setAttributedText:")',
    'class_getInstanceMethod(',
    'imp_implementationWithBlock(',
    'original(view, sel, repaired(value, for: view))', // 감싼 블록이 실제로 고친 글을 넘긴다 — 빠지면 고침이 통째로 꺼진다
    'value.attributes(at: 0, effectiveRange: nil).isEmpty', // 좁은 조건 — 첫 글자 속성 0인 글만
    '"defaultTextAttributes"',
    'responds(to: NSSelectorFromString(key))', // KVC 예외 대신 그대로 넘긴다
  ]) {
    expect([lit, src.includes(lit)]).toEqual([lit, true]);
  }
  // OnCreate는 main이 아닐 수 있다 — main 홉 없이 assumeIsolated면 앱 시작 직후 트랩(설계 R3)
  expect(src).toMatch(/OnCreate \{\s*DispatchQueue\.main\.async \{ MainActor\.assumeIsolated \{ MaxLengthStyle\.installOnce\(\) \} \}/); // 텍스트 검사 — 동작은 기기 쌍(U-424), 음성 판정 전용
  // class_addMethod를 먼저 — 부모(UITextView) IMP를 바꾸면 앱의 모든 글 칸이 바뀐다(설계 R4)
  expect(src).toMatch(/if !class_addMethod\(cls, sel, imp, method_getTypeEncoding\(method\)\) \{\s*(_ = )?method_setImplementation\(method, imp\)/); // 텍스트 검사 — 음성 판정 전용
  // 금지 — 클립보드 읽기(허용 창) · 부모 IMP 맞바꾸기 · 한 줄 칸(로그인 경로). 주석에도 쓰지 않는다
  for (const lit of ['UIPasteboard', 'method_exchangeImplementations', 'RCTUITextField']) {
    expect([lit, src.includes(lit)]).toEqual([lit, false]);
  }
  expect(podspec.toString('utf8')).toMatch(/s\.name\s*=\s*'MaxLengthStyle'/);
  expect(podspec.toString('utf8')).toMatch(/s\.swift_version\s*=\s*'5\.9'/);
  // ios/ 폴더는 지문 dir 원천(바이트째) — CR 바이트가 있으면 Windows 로컬 지문이 CI와 갈린다
  expect([swift.includes(0x0d), podspec.includes(0x0d)]).toEqual([false, false]);
});

test('REQ-633 · 모듈이 기대는 RN 이름이 설치본에 있고 고친 까닭(M2 줄)이 남아 있으며 RN 어댑터가 아직 칸 서식을 입히지 않는다', () => {
  const rn = join(__dirname, 'node_modules/react-native/Libraries/Text/TextInput');
  const read = (p: string) => readFileSync(join(rn, p), 'utf8');
  // 양성 대조 — 모듈이 기대는 이름이 있다(아래 0건 검사가 「엉뚱한 파일을 읽어 0건」이 아님을 함께 보인다)
  const iface = '@interface RCTUITextView : UITextView <RCTBackedTextInputViewProtocol>';
  expect([iface, read('Multiline/RCTUITextView.h').includes(iface)]).toEqual([iface, true]);
  const prop = '@property (nonatomic, strong, nullable) NSDictionary<NSAttributedStringKey, id> *defaultTextAttributes;';
  expect([prop, read('RCTBackedTextInputViewProtocol.h').includes(prop)]).toEqual([prop, true]);
  // 고친 까닭 — 잘린 글을 칸 글 사본에 끼워 setter로 직접 넣는 M2 줄(한 줄 · 여러 줄 각 1번)
  const adapter = read('RCTBackedTextInputDelegateAdapter.mm');
  for (const line of [
    '[attributedString replaceCharactersInRange:range withString:newText];',
    '[_backedTextInputView setAttributedText:[attributedString copy]];',
  ]) {
    expect([line, adapter.split(line).length - 1]).toEqual([line, 2]);
  }
  // RN이 #24989를 되살리면 이것이 빨개진다 — 이 모듈을 뺄지 다시 본다
  expect(adapter.split('defaultTextAttributes').length - 1).toBe(0);
});

test('REQ-161 · eas.json — development 프로필만 APP_VARIANT=development, production은 production, 그 밖 프로필엔 없다', () => {
  const build: Record<string, { env?: Record<string, string> }> = require('./eas.json').build;
  expect(build.development.env?.APP_VARIANT).toBe('development');
  expect(build.production.env?.APP_VARIANT).toBe('production');
  for (const [name, p] of Object.entries(build)) {
    if (name !== 'development' && name !== 'production') expect([name, p.env?.APP_VARIANT]).toEqual([name, undefined]);
  }
});

// ── PiP 창(설계 2026-12-20 §5.3 · §5.7) — 네이티브 모듈 pip. Swift는 이 PC에서 컴파일하지 못한다(EAS 빌드 · 기기가 잰다) ──
describe('PiP (설계 2026-12-20)', () => {
  const dir = join(__dirname, 'modules/pip');
  const SWIFT = ['ios/PipModule.swift', 'ios/PipController.swift', 'ios/PipRenderer.swift'];
  const swiftSrc = () => SWIFT.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  /** Swift 소스에 따옴표째 없는 신호 이름 — 이름이 갈리면 JS 판정(pipDropReason)이 조용히 0이 된다 */
  const missingSignals = (names: readonly string[], src: string) => names.filter((n) => !src.includes(`"${n}"`));
  /** 사설 API — KVC controlsStyle(심사 2.5.1). 주석도 본다(남긴 흔적도 잡는다) */
  const privateApi = (src: string) => (src.match(/controlsStyle/g) ?? []).length;

  test('PiP REQ-16 · 두 변형 모두 ios.infoPlist.UIBackgroundModes가 정확히 [\'audio\']다', () => {
    for (const v of [undefined, 'development']) {
      expect([v ?? 'production', configWith(v).ios?.infoPlist?.UIBackgroundModes]).toEqual([v ?? 'production', ['audio']]);
    }
  });

  test('PiP REQ-16 · pip 모듈 이름 · 설정 · podspec · JS 표면이 같고 ios/ 줄끝이 LF다', () => {
    expect(JSON.parse(readFileSync(join(dir, 'expo-module.config.json'), 'utf8'))).toEqual({
      platforms: ['apple'],
      apple: { modules: ['PipModule'] },
    });
    const src = swiftSrc();
    for (const lit of [
      'public final class PipModule: Module',
      'Name("Pip")',
      'Events("onToggle", "onState")',
      'Function("isSupported")',
      'AsyncFunction("configure")',
      'AsyncFunction("update")',
      'AsyncFunction("reassertAudio")',
      'OnDestroy',
      'pip.canStartPictureInPictureAutomaticallyFromInline = f.running',
      'restoreUserInterfaceForPictureInPictureStop',
      'pictureInPictureControllerShouldProhibitBackgroundAudioPlayback',
      'isPictureInPictureSuspended',
      '.mixWithOthers',
      'interruptionNotification',
      'didBecomeActiveNotification',
      'protectedDataWillBecomeUnavailableNotification',
      'invalidatePlaybackState()',
      'scaleBy(x: 6, y: -6)', // Quartz 원점은 왼쪽 아래 — 빠지면 글이 뒤집힌다(설계 §5.3 검토 #14) · 6배 = 188pt 판을 1128px로
      // 리뷰 #1524 — 앱이 잠들었다 깨어날 때의 began(짝 ended 없음)은 신호로 올리지 않는다
      'reason == AVAudioSession.InterruptionReason.appWasSuspended.rawValue',
      // 잠글 때마다 prohibit-asked가 다시 찍히게 — 나갈 때 되돌린다(U-605 증거)
      'self.prohibitAsked = false',
      // 신뢰 경계 — NaN · 무한대가 Int(Double)에서 앱을 죽이지 않게
      'allSatisfy(\\.isFinite)',
      // 설계 2026-12-20 — 목표 글은 JS가 조립해 넘긴다 · 설계 2026-12-22 — ‖면 누른 초에서 초침을 세운다
      '@Field var goalLabel: String',
      'if !playing { stopTick() }',
      'if pip.isPictureInPictureActive { startTick() }', // JS가 판을 보낼 때마다 다시 돌린다 — 버린 ‖에 세운 초침이 여기서 되살아난다
    ]) {
      expect([lit, src.includes(lit)]).toEqual([lit, true]);
    }
    // 비동기 함수마다 하나씩 — 하나라도 빠지면 그 함수의 assumeIsolated가 앱을 죽인다
    expect(src.match(/\}\.runOnQueue\(\.main\)/g)).toHaveLength(src.match(/AsyncFunction\(/g)!.length);
    const ts = readFileSync(join(dir, 'index.ts'), 'utf8');
    for (const lit of ["requireOptionalNativeModule<NativePip>('Pip')", "'onToggle'", "'onState'"]) {
      expect([lit, ts.includes(lit)]).toEqual([lit, true]);
    }
    const pod = readFileSync(join(dir, 'ios/Pip.podspec'), 'utf8');
    expect(pod).toMatch(/s\.name\s*=\s*'Pip'/);
    expect(pod).toMatch(/s\.platforms\s*=\s*\{ :ios => '17\.0' \}/);
    expect(pod).toMatch(/s\.swift_version\s*=\s*'5\.9'/);
    // ios/ 폴더는 지문 dir 원천(바이트째) — CR 바이트가 있으면 Windows 로컬 지문이 CI와 갈린다
    for (const f of [...SWIFT, 'ios/Pip.podspec']) expect([f, readFileSync(join(dir, f)).includes(0x0d)]).toEqual([f, false]);
  });

  test('PiP REQ-16 · 신호 이름 표(PIP_SIGNALS)의 글자가 모두 Swift 소스에 따옴표째 있다 — 빠진 이름은 잡힌다', () => {
    const { PIP_SIGNALS } = require('./src/lib/pip') as typeof import('./src/lib/pip');
    const src = swiftSrc();
    expect(missingSignals(PIP_SIGNALS, src)).toEqual([]);
    // 양성 대조 — 표에 없는 이름은 같은 검사기가 잡는다
    expect(missingSignals([...PIP_SIGNALS, 'no-such-signal'], src)).toEqual(['no-such-signal']);
  });

  /** 우리가 창을 닫는 자리 수 · 그중 바로 앞줄에 stop-call 신호가 있는 자리 수 — 로그에서 「우리가 닫음」과 「iOS · 사람이 닫음」을 가르는 증거 */
  const closes = (src: string) => [(src.match(/\.stopPictureInPicture\(\)/g) ?? []).length, (src.match(/signal\("stop-call"\)\n\s*pip\.stopPictureInPicture\(\)/g) ?? []).length];

  test('PiP REQ-27 · 우리가 창을 닫는 자리는 하나이고 stop-call 신호가 바로 앞선다 — 신호 없는 둘째 자리는 잡힌다', () => {
    expect(closes(swiftSrc())).toEqual([1, 1]);
    expect(closes(`${swiftSrc()}\n    pip.stopPictureInPicture()`)).toEqual([2, 1]); // 양성 대조
  });

  /** 그 신호 바로 다음 줄이 이 코드인가 */
  const after = (src: string, state: string, line: string) => src.split('\n').some((l, i, all) => l.trim() === `signal("${state}")` && (all[i + 1] ?? '').trim().startsWith(line));

  test('PiP REQ-27 · 앱이 앞에 오면 창을 곧바로 닫는다 — 창이 다 떴을 때 이미 앱 앞이면 그때 닫는다 · 돌아가기는 화면을 옮기지 않는다', () => {
    const src = swiftSrc();
    expect(after(src, 'active', 'closeNow()')).toBe(true);
    expect(src).toContain('if UIApplication.shared.applicationState == .active { Self.onMain { [weak self] in self?.closeNow() } }');
    expect(after(src, 'restore', 'completionHandler(true)')).toBe(true);
    // 확대 단추를 가르던 장치가 남아 있지 않다 — 닫기를 미루거나 건너뛰면 창이 앱 위에 남는다
    expect(`${src}${readFileSync(join(dir, 'index.ts'), 'utf8')}`.match(/onRestore|\bhold\b|stopping|asyncAfter/g)).toBeNull();
  });

  test('PiP REQ-25 · 전화는 처음 본 통화에 한 번만 call-began — 받았는지로 가르지 않고, 이미 하던 통화는 벨로 세지 않는다', () => {
    const src = swiftSrc();
    // 이미 하던 통화를 먼저 적고 델리게이트를 건다
    expect(src).toMatch(/knownCalls = Set\(calls\.calls\.map\(\\\.uuid\)\)[^\n]*\n\s*calls\.setDelegate\(self, queue: \.main\)/);
    expect(src).toContain(`      if ended {
        signal("call-ended")
      } else if knownCalls.insert(id).inserted {
        signal("call-began", `);
    expect(src).toContain('calls.setDelegate(nil, queue: nil)'); // 다시 실릴 때 옛 델리게이트가 남지 않게
    expect(readFileSync(join(dir, 'ios/Pip.podspec'), 'utf8')).toMatch(/s\.frameworks\s*=.*'CallKit'/);
  });

  test('PiP REQ-28 · 창 그림의 색은 앱 밝은 팔레트와 같다', () => {
    const { palette } = require('./src/theme/tokens') as typeof import('./src/theme/tokens');
    const src = readFileSync(join(dir, 'ios/PipRenderer.swift'), 'utf8');
    const drawn = [...src.matchAll(/private let (\w+) = UIColor\(red: 0x(..) \/ 255, green: 0x(..) \/ 255, blue: 0x(..) \/ 255, alpha: 1\)/g)].map(([, name, r, g, b]) => [name, `#${r}${g}${b}`]);
    expect(drawn.map(([name]) => name)).toEqual(['bg', 'ink', 'text2', 'mark', 'signal', 'lampOff']);
    for (const [name, hex] of drawn) expect([name, hex]).toEqual([name, palette.light[name as 'bg']]);
  });

  test('PiP REQ-29 · 시간 범위는 끝이 있고(live=1 · tb=0만 예외) 목표를 채워도 끝까지 하루 넘게 남는다 — 앱이 잠들어도 재생 위치가 끝에 닿지 않는다', () => {
    const src = swiftSrc();
    expect(src).toContain('@Field var live: Bool = false');
    expect(src).toContain('guard !settings.live, let tb = display?.controlTimebase else { return CMTimeRange(start: .zero, duration: .positiveInfinity) }');
    // 창 컨트롤러를 만드는 순간 물어도 끝이 있다 — 재생 시계를 먼저 걸어 두고, 아직 판이 없으면 빈 막대로 답한다
    expect(src).toMatch(/ display = layer[^\n]*\n\s*let controller = AVPictureInPictureController\(/);
    expect(src).toContain('var ratio = 0.0');
    // 막대 = 오늘 ÷ 목표 — 시작을 그 비율만큼 뒤로 물리고 길이는 자 하나다
    expect(src).toContain('if let f = frame, f.goalSeconds > 0 { ratio = Double(f.seconds(at: Self.nowMs())) / f.goalSeconds }');
    expect(src).toMatch(/start: CMTimebaseGetTime\(tb\) - CMTime\(seconds: done \* Self\.span, preferredTimescale: 1\),\n\s*duration: CMTime\(seconds: Self\.span, preferredTimescale: 1\)\)/);
    const span = Number(/static let span = (\S+)/.exec(src)?.[1]);
    const [, full, floor] = (/let done = min\((0\.\d+), max\((\S+), ratio\)\)/.exec(src) ?? []).map(Number);
    expect(span * (1 - full)).toBeGreaterThan(24 * 3600);
    expect(span * floor).toBeGreaterThanOrEqual(1); // 목표 없음 · 공부도 지금 시각이 범위의 시작과 겹치지 않는다(범위는 지금을 담아야 한다)
    // 재생 시계를 그 길이만큼 앞에 둔다 — 켠 지 얼마 안 된 기기에서도 범위의 시작이 0 아래로 내려가지 않는다
    expect(src).toContain('CMTimebaseSetTime(tb, time: CMClockGetTime(CMClockGetHostTimeClock()) + CMTime(seconds: Self.span, preferredTimescale: 1))');
    // 막대는 다시 물을 때만 움직인다 — 창이 떠 있는 동안 1분마다. 위치는 재생 시계에서 나오니 속도를 먼저 맞추고 묻게 한다
    expect(src).toContain('if shownSecond / 60 != minute { pip?.invalidatePlaybackState() }');
    expect(src).toMatch(/CMTimebaseSetRate\(tb, rate: f\.running \? 1 : 0\) \}\n\s*pip\.invalidatePlaybackState\(\)/);
  });

  test('PiP REQ-30 · 큰 시계는 이번 측정(startMs), 「오늘 N분」 · 눈금 막대는 오늘 합계로 그린다 — JS가 보내는 창 값 이름은 모두 Swift @Field에 있다(빠지면 조용히 기본값이 된다)', () => {
    const src = swiftSrc();
    for (const lit of [
      'max(0, Int(((min(t, capMs) - startMs) / 1000).rounded(.down)))',
      'renderer.render(f, clock: s, today: f.seconds(at: now))',
      'drawLine(Self.clock(clock), ',
      '"오늘 \\(Self.duration(today))"',
      'CGFloat(today) / CGFloat(f.goalSeconds)',
      'let elapsed = Self.nowMs() - f.startMs', // 초침은 큰 시계의 초 경계에 — 어제 시작한 측정은 오늘 0시와 초가 어긋난다
    ]) {
      expect([lit, src.includes(lit)]).toEqual([lit, true]);
    }
    const names = (block: string | undefined, re: RegExp) => [...(block ?? '').matchAll(re)].map((m) => m[1]).sort();
    const js = names(/interface NativeFrame \{([\s\S]*?)\n\}/.exec(readFileSync(join(dir, 'index.ts'), 'utf8'))?.[1], /^ {2}(\w+):/gm);
    expect(js).toContain('startMs');
    expect(names(/struct PipFrame: Record \{([\s\S]*?)\n\}/.exec(src)?.[1], /@Field var (\w+):/g)).toEqual(js);
  });

  test('PiP REQ-16 · 사설 API controlsStyle이 ios/ 소스에 없다 — 심은 줄은 잡힌다', () => {
    expect(privateApi(swiftSrc())).toBe(0);
    expect(privateApi('controller.setValue(1, forKey: "controlsStyle")')).toBe(1); // 양성 대조
  });
});
