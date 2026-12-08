// 여백 말로 쓰기 판정(설계 2026-11-23 · 11-30 개정). 연결은 useDictation.ts — 이 파일은 모듈 타입만 쓴다(jest가 네이티브 모듈 없이 읽는다).
import type { ExpoSpeechRecognitionErrorCode, ExpoSpeechRecognitionOptions } from 'expo-speech-recognition';

/** 목소리는 기기 밖으로 나가지 않는다 — 기기 안 인식 필수(서버로 새는 자리는 voiceReady가 막는다 · REQ-506). */
export const START_OPTIONS = {
  lang: 'ko-KR',
  interimResults: true,
  continuous: true,
  requiresOnDeviceRecognition: true,
  addsPunctuation: true,
  iosTaskHint: 'dictation',
  maxAlternatives: 1,
} as const satisfies ExpoSpeechRecognitionOptions;
export const LISTEN_IDLE_MS = 30_000; // 들은 말이 이만큼 안 바뀌면 멈춘다(REQ-510)

/** ⓐ 게이트(사용자 결정 2026-11-30 · 12-01 지역 · 설계 8.0): 기기 언어 첫째가 한국어 · 지역 대한민국 · 기본 인식기 기기 안 · 사용 가능.
 *  languages · locale은 Settings.get 값 그대로(AppleLanguages · AppleLocale) — 모양을 여기서 본다 */
export function voiceReady(p: { languages: unknown; locale: unknown; onDevice: boolean; available: boolean }): boolean {
  const first = Array.isArray(p.languages) ? p.languages[0] : undefined;
  return typeof first === 'string' && /^ko(?:[-_]|$)/i.test(first) && typeof p.locale === 'string' && /[_-]KR(?:@|$)/.test(p.locale) && p.onDevice && p.available;
}

/** 한 번 듣는 동안 들은 말(REQ-504) — done = 닫힌 마디(최종) · live = 열린 마디(중간 결과) · closed = 바로 앞 결과가 최종 · taken = 이미 넣었다(REQ-508) */
export type Heard = { done: string[]; live: string; closed: boolean; taken?: true };
export const EMPTY_HEARD: Heard = { done: [], live: '', closed: false };
/** 떠나며 · 백그라운드에서 넣은 뒤(commitNow) — 늦게 온 결과(abort가 끊기 전에 이미 줄 선 것)는 hear가 버린다. 끝 사건이 한 번 더 넣지 않게(REQ-508) */
export const TAKEN: Heard = { ...EMPTY_HEARD, taken: true };

const bare = (s: string) => s.replace(/[\p{P}\p{Z}\s]/gu, ''); // 띄어쓰기 · 문장부호만 다른 같은 말(marginSave.ts showsThought와 같은 꼴)

export function hear(h: Heard, r: { isFinal: boolean; transcript: string }): Heard {
  if (h.taken) return h; // 넣은 뒤 늦게 온 결과 — 버린다(넣은 글을 고쳐 쓰지 않는다)
  const t = r.transcript.trim(); // 앞 공백은 모듈 땜질(첫 최종 뒤 모든 결과)이지 조각 표시가 아니다
  if (t === '') return h; // 빈 결과(최종 뒤 transcriptions 0)는 아무것도 바꾸지 않는다
  if (!r.isFinal) return { done: h.done, live: t, closed: false }; // 마디 안 중간 결과는 통째로 바꿔 쓴다 · 최종 뒤 중간 결과는 새 마디를 연다
  const n = h.done.length;
  if (h.closed && n > 0 && bare(h.done[n - 1]) === bare(t)) return { done: [...h.done.slice(0, -1), t], live: '', closed: true }; // 멈춘 뒤 같은 최종이 또 온다(A · B) — 겹치지 않는다
  return { done: [...h.done, t], live: '', closed: true }; // 최종은 그 마디를 최종 글로 닫는다(마지막 중간 결과와 달라도 — B 「써버」 → 「서버」)
}
export const heardText = (h: Heard): string => [...h.done, h.live].filter((s) => s !== '').join(' ');

/** 들은 말을 생각 끝에 붙인다(REQ-502) — 한도를 넘으면 들은 말 뒤를 잘라 자른 수를 낸다(REQ-503 · 서로게이트 반쪽 0) */
export function appendSpoken(text: string, spoken: string, max: number): { text: string; cut: number } {
  const s = spoken.trim();
  if (s === '') return { text, cut: 0 };
  const joiner = text === '' || /\s$/.test(text) ? '' : ' ';
  let room = max - text.length - joiner.length;
  if (room <= 0) return { text, cut: s.length };
  if (room < s.length && /[\uD800-\uDBFF]/.test(s[room - 1])) room--;
  if (room <= 0) return { text, cut: s.length };
  const put = s.slice(0, room);
  return { text: text + joiner + put, cut: s.length - put.length };
}

export type Failure = 'permission' | 'unsupported' | 'silence' | 'interrupted' | 'busy' | 'other';
/** 오류 종류(REQ-507) — permission은 오류 코드가 아니라 start의 마이크 권한에서 나온다. heard = 들은 말이 있다(넣기만 · 못 들음 알림 0) */
export function failureOf(code: ExpoSpeechRecognitionErrorCode, heard: boolean): Failure | null {
  switch (code) {
    case 'aborted':
      return null;
    case 'no-speech':
    case 'speech-timeout':
      return heard ? null : 'silence';
    case 'interrupted':
      return 'interrupted';
    case 'audio-capture':
    case 'busy':
      return 'busy';
    case 'not-allowed':
    case 'service-not-allowed':
    case 'language-not-supported':
      return 'unsupported';
    default:
      return 'other'; // network(기기 안 음성 프로세스 끊김 1101 · 1107) · bad-grammar · client · too-many-requests · unknown · 새 코드
  }
}

export const FAILURE_NOTICE: Record<Failure, { message: string; tone: 'info' | 'error'; settings?: true }> = {
  permission: { message: '마이크를 쓸 수 없어요 — 설정에서 Hootnote의 마이크를 켜 주세요', tone: 'error', settings: true },
  unsupported: { message: '이 기기에서는 말로 쓰기를 쓸 수 없어요 — 키보드의 받아쓰기를 써 주세요', tone: 'error' },
  silence: { message: '말소리를 듣지 못했어요', tone: 'info' },
  interrupted: { message: '다른 소리 때문에 듣기를 멈췄어요', tone: 'info' },
  busy: { message: '마이크를 열지 못했어요 — 잠시 뒤 다시 눌러 주세요', tone: 'error' },
  other: { message: '말로 쓰기를 멈췄어요 — 다시 눌러 주세요', tone: 'error' },
};

/** 어휘 힌트(REQ-505 · V9) — 그 쪽지 책의 제목 · 저자 */
export const speechHints = (b: { title: string; author: string | null } | null): string[] =>
  [b?.title, b?.author].filter((s): s is string => !!s && s.trim() !== '');
