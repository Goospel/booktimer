// 여백 말로 쓰기 연결(설계 2026-11-23 · 11-30 개정). 판정은 dictation.ts(테스트), 여기는 모듈 · 기기 언어 · 타이머 · 앱 상태 연결만.
// 모듈이 없는 바이너리에서도 화면이 돌게 패키지 JS를 import하지 않는다 — 패키지 JS는 import 때 requireNativeModule로 던진다(REQ-513).
import { requireOptionalNativeModule } from 'expo';
import type { ExpoSpeechRecognitionModule } from 'expo-speech-recognition'; // 값이 아니라 typeof로만(모듈 타입 클래스는 index가 내보내지 않는다)
import { useEffect, useRef, useState } from 'react';
import { AppState, Settings } from 'react-native';

import { EMPTY_HEARD, type Failure, failureOf, type Heard, hear, heardText, LISTEN_IDLE_MS, START_OPTIONS, TAKEN, voiceReady } from './dictation';
import { reassertPipAudio } from './pipSync';

const SR = requireOptionalNativeModule<typeof ExpoSpeechRecognitionModule>('ExpoSpeechRecognition');

/** ⓐ 게이트를 지금 값으로(REQ-506) — 기기 언어 · 지역은 RN Settings(iOS AppleLanguages · AppleLocale). 무엇이든 못 읽으면 거짓 = 키 숨김 · 시작 안 함 */
function gate(): boolean {
  if (!SR) return false;
  try {
    return voiceReady({
      languages: Settings.get('AppleLanguages'),
      locale: Settings.get('AppleLocale'),
      onDevice: SR.supportsOnDeviceRecognition(),
      available: SR.isRecognitionAvailable(),
    });
  } catch {
    return false;
  }
}

/** 오디오 세션을 놓아 다른 앱 소리가 돌아오게(REQ-511 · V0 U-306) — 놓기가 던져도 넣기는 그대로 */
function releaseSession() {
  try {
    SR?.setAudioSessionActiveIOS(false, { notifyOthersOnDeactivation: true });
  } catch {
    // 아직 I/O가 돌면 던질 수 있다 — 음악이 안 돌아오면 U-317 · U-312
  }
  reassertPipAudio(); // 측정 중이면 PiP 창의 섞는 설정으로 다시 잡는다 — 다음에 나가도 창이 뜨게(PiP REQ-09)
}

export type DictState = 'idle' | 'starting' | 'listening' | 'stopping';

/** 이른 반환보다 위에서 부른다(훅 규칙). onText = 들은 말을 한 번에 넣는다(끝 사건 · 앱이 뒤로 · 떠날 때 commitNow) */
export function useDictation(p: { hints: string[]; onText: (spoken: string) => void; onFailure: (f: Failure) => void }) {
  const cb = useRef(p);
  cb.current = p; // 렌더마다 최신 — 떠날 때 정리 · 사건 처리기는 첫 렌더 클로저다
  const [ready] = useState(gate); // 마운트 때 한 번(네이티브 두 함수는 인식기를 만든다) — 기기 언어를 바꾸면 iOS가 앱을 다시 띄운다
  const [state, setState] = useState<DictState>('idle');
  const [live, setLive] = useState('');
  const heard = useRef<Heard>(EMPTY_HEARD);
  const phase = useRef<DictState>('idle');
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(false);

  function setPhase(s: DictState) {
    phase.current = s;
    setState(s);
  }
  function fail(f: Failure) {
    setPhase('idle');
    cb.current.onFailure(f);
  }
  function clearIdle() {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = null;
  }
  function armIdle() {
    clearIdle();
    idleTimer.current = setTimeout(stop, LISTEN_IDLE_MS); // 들은 말이 30초 안 바뀌면 멈춘다(REQ-510)
  }

  async function start() {
    if (!SR || phase.current !== 'idle') return;
    setPhase('starting');
    const mic = await SR.requestMicrophonePermissionsAsync().catch(() => null); // 마이크만 — 음성 인식 권한 API 0(REQ-506)
    if (!alive.current) return; // 기다리는 사이 화면을 떠났다 — 정리가 끝난 뒤 마이크를 켜지 않는다(연속 모드는 스스로 끝나지 않는다 · REQ-508)
    if (!mic?.granted) return fail('permission');
    if (!gate()) return fail('unsupported'); // 사생활의 막이 — 마이크 권한 뒤 · 모듈 시작 앞에서 다시(REQ-506)
    heard.current = EMPTY_HEARD; // 앞 듣기의 TAKEN도 여기서 풀린다
    setLive('');
    try {
      SR.start({ ...START_OPTIONS, contextualStrings: cb.current.hints });
    } catch {
      fail('other');
    }
  }

  function stop() {
    if (phase.current !== 'listening') return;
    setPhase('stopping');
    SR?.stop(); // 최종 결과 → 끝 사건
  }

  // 렌더마다 같은 함수 — ref만 읽는다. 상태가 아니라 heard부터 본다: 화면 정리 ↔ 훅 정리 · 끝 사건 ↔ 백그라운드 어느 순서든 한 번만 넣는다
  const commitNow = useRef(() => {
    const t = heardText(heard.current);
    heard.current = TAKEN; // 넣은 뒤 늦게 온 결과는 hear가 버린다 — 끝 사건이 한 번 더 넣지 않게(REQ-508)
    if (t) cb.current.onText(t);
    if (phase.current !== 'idle') SR?.abort();
  }).current;

  useEffect(() => {
    if (!SR) return;
    alive.current = true;
    const subs = [
      SR.addListener('start', () => {
        setPhase('listening');
        armIdle();
      }),
      SR.addListener('result', (e) => {
        const before = heardText(heard.current);
        heard.current = hear(heard.current, { isFinal: e.isFinal, transcript: e.results[0]?.transcript ?? '' });
        const now = heardText(heard.current);
        if (now === before) return; // 같은 최종 반복 · 넣은 뒤(TAKEN)는 다시 재지 않는다
        setLive(now);
        armIdle();
      }),
      SR.addListener('error', (e) => {
        if (phase.current === 'starting') setPhase('idle'); // 모듈 시작 실패는 끝 사건 없이 오류만 온다 — 잠금을 바로 푼다(REQ-509)
        if (heard.current.taken) return; // 넣은 뒤(떠남 · 백그라운드)는 사용자가 끊은 것 — 알리지 않는다
        const f = failureOf(e.error, heardText(heard.current) !== '');
        if (f) cb.current.onFailure(f);
      }),
      SR.addListener('nomatch', () => {
        if (!heard.current.taken && heardText(heard.current) === '') cb.current.onFailure('silence'); // 빈 최종 · 203 + Siri 1도 못 들음이다(REQ-507)
      }),
      SR.addListener('end', () => {
        clearIdle();
        const t = heardText(heard.current);
        heard.current = EMPTY_HEARD;
        setLive('');
        setPhase('idle');
        if (t) cb.current.onText(t);
        releaseSession(); // phase와 상관없이 — 시작 전 오류로 이미 idle이어도 모듈이 세션을 켰을 수 있다
      }),
    ];
    const app = AppState.addEventListener('change', (st) => {
      if (st === 'background') commitNow(); // inactive(제어 센터 · 권한 창)는 그대로 듣는다
    });
    return () => {
      alive.current = false;
      clearIdle();
      for (const s of subs) s.remove();
      app.remove();
      // heard · phase는 건드리지 않는다 — 넣기는 쪽지 정리의 commitNow 한 곳이 한다(REQ-508). 여기는 마이크를 끄고 세션만 놓는다
      if (phase.current !== 'idle') {
        const once = SR.addListener('end', () => {
          once.remove();
          releaseSession();
        });
        SR.abort();
      }
    };
  }, []);

  return { ready, state, live, start, stop, commitNow };
}
