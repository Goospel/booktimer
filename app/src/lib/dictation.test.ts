import type { ExpoSpeechRecognitionErrorCode } from 'expo-speech-recognition';

import {
  appendSpoken,
  EMPTY_HEARD,
  failureOf,
  type Heard,
  hear,
  heardText,
  LISTEN_IDLE_MS,
  speechHints,
  START_OPTIONS,
  TAKEN,
  voiceReady,
} from './dictation';

// 여백 말로 쓰기(설계 2026-11-23 · 11-30 개정). 픽스처는 V0 기기 실측 결과 순서(2026-11-30 · iPhone · iOS 26 계열 · 설계 11절 끝 원문)
const feed = (seq: [boolean, string][], h0: Heard = EMPTY_HEARD) => seq.reduce((h, [isFinal, transcript]) => hear(h, { isFinal, transcript }), h0);
const run = (seq: [boolean, string][]) => heardText(feed(seq));

// 시퀀스 A — 쉬지 않고 세 문장 · 비행기 모드(원문의 「…」는 첫 줄의 앞부분 — A_HEAD로 되살렸다)
const A_HEAD = '오늘은 퇴근 길 지하철에서 30분 쯤 책을 읽었다. 이 장면에서 주인공이 왜 그런 선택을 했는지 아직 잘 모르겠다. 생각을 말로 하니깐 글로 쓰는 것보다 휠 훨씬 빨리 ';
const SEQ_A: [boolean, string][] = [
  [false, `${A_HEAD}정리`], [false, `${A_HEAD}정리되`], [false, `${A_HEAD}정리 되는`], [false, `${A_HEAD}정리 되는느`],
  [false, `${A_HEAD}정리 되는 느낌`], [false, `${A_HEAD}정리 되는 느낌이`], [false, `${A_HEAD}정리 되는 느낌이.`],
  [false, `${A_HEAD}정리 되는 느낌이다`], [false, `${A_HEAD}정리 되는 느낌이다.`],
  [true, `${A_HEAD}정리 되는 느낌이다.`], [true, ` ${A_HEAD}정리 되는 느낌이다.`],
];
const A_FINAL = `${A_HEAD}정리 되는 느낌이다.`;

// 시퀀스 B — 쉬어 가며 긴 말 · 한 번 듣기(「…」로 줄인 중간 결과는 뺐다 — 중간 결과는 바꿔 쓰므로 결과가 같다)
const SEQ_B: [boolean, string][] = [
  [false, '써'], [false, '소고'], [false, '소고기를'], [false, '소고기를 다쳤는지쳤는'], [false, '소고기를 다쳤는지 확는'], [false, '소고기를 다쳤는지 확인'],
  [true, '소고기리 다쳤는지 확인'],
  [false, ' 비'], [false, ' 비행기 모드 끄고'], [false, ' 비행기 모드끄 끄고'], [false, ' 비행기 모드 끄고 Wi-Fi 가 다시 붙을 때까지 몇 초 기다립니다'],
  [true, ' 비행기 모드 끄고 Wi-Fi 가 다시 붙을 때까지 몇 초 기다립니다'],
  [false, '  써'], [false, ' 서버'], [false, ' 서버 버드'], [false, ' 서 버드'], [false, ' 써버 듣기'],
  [false, ' 써버 듣기 대조군을 누르면 누르고 아무 문장이나 하나만 한 뒤 멈추기를 누릅니다 오류가 다른 정상입 니다 한글 결과가 나오면 거기서 멈추고 알려 주세요'],
  [true, ' 서버 듣기 대조군을 누르면 누르고 아무 문장이나 하나만 한 뒤 멈추기를 누릅니다 오류가 다 정상입니다 한글 결과가 나오면 거기서 멈추고 알려 주세요'],
  [false, ' 긴'], [false, ' 긴 말 기기 안 듣기를 누르고 구 입 초 동안 쉬어가며 아무튼 이야기나 합니다'],
  [true, ' 긴 말 기기 안 듣기를 누르고 구 입 초 동안 쉬어가며 아무튼 이야기나 합니다'],
  [false, ' 멈'], [false, ' 멈추기를 누릅니다 중간에 수저를 꺼졌는지를 제가 기록에서 봅니다'],
  [true, ' 멈추기를 누릅니다 중간에 수저로 꺼졌는지를 제가 기록에서 봅니다'],
  [false, ' 음'], [false, ' 음악이 다시 나오는지 음악 앱에서 음악을 듭니다. 작성 글로 돌아와 기기 안 듣기를 누르고 음악이 멈 추는지 봅니다.'],
  [true, ' 음악이 다시 나오는지 음악 앱에서 음악을 듭니다. 작성 글로 돌아와 기기 안 듣기를 누르고 음악이 멈추는지 봅니다.'],
  [true, ' 음악이 다시 나오는지 음악 앱에서 음악을 듭니다. 작성 글로 돌아와 기기 안 듣기를 누르고 음악이 멈추는지 봅니다.'],
];
const B_FINAL = [
  '소고기리 다쳤는지 확인',
  '비행기 모드 끄고 Wi-Fi 가 다시 붙을 때까지 몇 초 기다립니다',
  '서버 듣기 대조군을 누르면 누르고 아무 문장이나 하나만 한 뒤 멈추기를 누릅니다 오류가 다 정상입니다 한글 결과가 나오면 거기서 멈추고 알려 주세요',
  '긴 말 기기 안 듣기를 누르고 구 입 초 동안 쉬어가며 아무튼 이야기나 합니다',
  '멈추기를 누릅니다 중간에 수저로 꺼졌는지를 제가 기록에서 봅니다',
  '음악이 다시 나오는지 음악 앱에서 음악을 듭니다. 작성 글로 돌아와 기기 안 듣기를 누르고 음악이 멈추는지 봅니다.',
].join(' ');

test('REQ-504 · V0 시퀀스 A — 쉬지 않고 말한 한 마디: 중간 결과가 앞부분을 바꿔도 바꿔 쓰고, 멈춘 뒤 같은 최종이 앞 공백을 달고 또 와도 한 번만', () => {
  expect(run(SEQ_A)).toBe(A_FINAL);
});

test('REQ-504 · V0 시퀀스 B — 쉬어 가며 말한 여섯 마디: 최종이 마지막 중간 결과(앞부분까지)를 고쳐 써도 받고, 새 마디는 한 칸으로 잇고, 멈춘 뒤 반복 최종은 겹치지 않는다', () => {
  expect(run(SEQ_B)).toBe(B_FINAL);
  // 양성 대조 — 픽스처가 옛 결함을 실제로 가른다. 첫 판(11-23) 규칙 견본: 받은 글이 said로 시작하면 그 뒤만, 아니면 전체 · 최종이면 said에 잇는다
  const oldHear = (h: { said: string; live: string }, r: { isFinal: boolean; transcript: string }) => {
    const t = r.transcript.trim();
    if (t === '') return { said: h.said, live: '' };
    const rest = t.startsWith(h.said) ? t.slice(h.said.length).trim() : t;
    return r.isFinal ? { said: [h.said, rest].filter(Boolean).join(' '), live: '' } : { said: h.said, live: rest };
  };
  const runOld = (seq: [boolean, string][]) => {
    const h = seq.reduce((a, [isFinal, transcript]) => oldHear(a, { isFinal, transcript }), { said: '', live: '' });
    return [h.said, h.live].filter(Boolean).join(' ');
  };
  expect(runOld(SEQ_B)).not.toBe(B_FINAL); // 마지막 마디가 두 번
  // 반복 대조를 뺀 견본(「최종은 늘 새 마디」)은 A에서 A_FINAL을 두 번 낸다
  const noRepeat = (seq: [boolean, string][]) => seq.filter(([f, t]) => f && t.trim() !== '').map(([, t]) => t.trim()).join(' ');
  expect(noRepeat(SEQ_A)).not.toBe(A_FINAL);
});

test('REQ-504 · 바로 앞 최종과 띄어쓰기 · 문장부호만 다른 최종은 그 마디를 바꾸고, 낱말이 다른 최종 · 같은 말의 새 마디는 잃지 않고 잇는다', () => {
  expect(run([[true, '가 나'], [true, ' 가 나.']])).toBe('가 나.');
  expect(run([[true, '가.'], [true, ' 나.']])).toBe('가. 나.');
  expect(run([[true, '좋다.'], [false, ' 좋다'], [true, ' 좋다.']])).toBe('좋다. 좋다.'); // 같은 말의 새 마디 — 지우지 않는다
});

test('REQ-504 · 빈 결과는 아무것도 바꾸지 않고, 끝나기 전 열린 마디도 들은 말이다(끊김 · 오류 · 떠남)', () => {
  expect(run([[false, '가'], [false, ''], [true, '']])).toBe('가');
  expect(run([[true, '가.'], [true, '']])).toBe('가.');
  expect(run([[true, '가.'], [false, ' 나']])).toBe('가. 나');
  expect(heardText(EMPTY_HEARD)).toBe('');
  expect(run([[true, '가.'], [false, '  나']])).toBe('가. 나'); // 두 칸 열린 마디(시퀀스 B 「  써」 꼴) — 앞 공백 한 칸만 떼는 구현은 여기서 빨갛다
  expect(run([[true, '가.'], [true, ''], [true, ' 가.']])).toBe('가.'); // 빈 최종은 반복 대조 상태도 바꾸지 않는다
});

test('REQ-502 · 들은 말은 내 생각 끝에 붙인다 — 빈 칸 · 끝 공백 · 끝 줄바꿈 · 끝 글자 · 들은 말 앞뒤 공백 걷기 · 빈 말이면 그대로', () => {
  expect(appendSpoken('', '오늘 읽었다', 100)).toEqual({ text: '오늘 읽었다', cut: 0 });
  expect(appendSpoken('첫 줄\n', ' 둘째 ', 100)).toEqual({ text: '첫 줄\n둘째', cut: 0 });
  expect(appendSpoken('읽었다.', '좋았다', 100)).toEqual({ text: '읽었다. 좋았다', cut: 0 });
  expect(appendSpoken('읽었다 ', '좋았다', 100)).toEqual({ text: '읽었다 좋았다', cut: 0 });
  expect(appendSpoken('그대로', '  ', 100)).toEqual({ text: '그대로', cut: 0 });
});

test('REQ-503 · 한도를 넘으면 들은 말 뒤를 자르고 자른 수를 낸다 — 딱 맞으면 0 · 이미 꽉 차면 전부 · 이모지 반쪽을 남기지 않는다', () => {
  expect(appendSpoken('12345678', 'abc', 10)).toEqual({ text: '12345678 a', cut: 2 });
  expect(appendSpoken('123456', 'abc', 10)).toEqual({ text: '123456 abc', cut: 0 }); // 딱 맞음
  expect(appendSpoken('1234567890', 'abc', 10)).toEqual({ text: '1234567890', cut: 3 }); // 꽉 참
  expect(appendSpoken('123456789', 'abc', 10)).toEqual({ text: '123456789', cut: 3 }); // 이음표만 들어갈 자리 — 공백만 붙이지 않는다
  const r = appendSpoken('1234567', 'a😀', 10); // 자리 2 = 'a' + 높은 서로게이트 — 반쪽을 남기지 않는다
  expect(r).toEqual({ text: '1234567 a', cut: 2 });
  expect(/[\uD800-\uDBFF]$/.test(r.text)).toBe(false);
  expect(appendSpoken('12345678', '😀', 10)).toEqual({ text: '12345678', cut: 2 }); // 반쪽을 빼니 자리 0 — 이음표만 붙이지 않는다
});

test('REQ-505 · 듣기 설정은 ko-KR · 기기 안 인식 필수 · 연속 · 중간 결과 · 문장부호 · 받아쓰기 힌트 · 대안 1 · 어휘 힌트는 제목 · 저자(빈 값은 뺀다) · 무음 멈춤 30초', () => {
  expect(START_OPTIONS).toEqual({
    lang: 'ko-KR',
    interimResults: true,
    continuous: true,
    requiresOnDeviceRecognition: true,
    addsPunctuation: true,
    iosTaskHint: 'dictation',
    maxAlternatives: 1,
  });
  expect(speechHints({ title: '메밀꽃 필 무렵', author: '이효석' })).toEqual(['메밀꽃 필 무렵', '이효석']);
  expect(speechHints({ title: '메밀꽃 필 무렵', author: null })).toEqual(['메밀꽃 필 무렵']);
  expect(speechHints({ title: '메밀꽃 필 무렵', author: '  ' })).toEqual(['메밀꽃 필 무렵']);
  expect(speechHints(null)).toEqual([]);
  expect(LISTEN_IDLE_MS).toBe(30_000);
});

test('REQ-507 · 오류를 종류로 가른다 — 기기 안 불가 · 못 들음 · 끊김 · 바쁨 · 그 밖 · aborted는 알리지 않는다 · 들은 말이 있으면 못 들음도 알리지 않는다', () => {
  const table: [ExpoSpeechRecognitionErrorCode, ReturnType<typeof failureOf>][] = [
    ['aborted', null],
    ['audio-capture', 'busy'],
    ['interrupted', 'interrupted'],
    ['bad-grammar', 'other'],
    ['language-not-supported', 'unsupported'],
    ['network', 'other'], // 이 모듈의 network는 기기 안 음성 프로세스 끊김(1101 · 1107) — 기기 안 불가가 아니다
    ['no-speech', 'silence'],
    ['not-allowed', 'unsupported'],
    ['service-not-allowed', 'unsupported'],
    ['busy', 'busy'],
    ['client', 'other'],
    ['speech-timeout', 'silence'],
    ['too-many-requests', 'other'],
    ['unknown', 'other'],
  ];
  expect(table).toHaveLength(14); // 오류 합집합 14개 전부
  for (const [code, want] of table) expect([code, failureOf(code, false)]).toEqual([code, want]);
  expect(failureOf('no-speech', true)).toBeNull();
  expect(failureOf('speech-timeout', true)).toBeNull();
  expect(failureOf('interrupted', true)).toBe('interrupted');
  expect(failureOf('aborted', true)).toBeNull();
});

test('REQ-506 · ⓐ 게이트 — 기기 언어 첫째가 한국어 · 지역 대한민국이고 기본 인식기가 기기 안 · 사용 가능일 때만(모양이 다르면 거짓)', () => {
  const ok = { languages: ['ko-KR', 'en-KR'] as unknown, locale: 'ko_KR' as unknown, onDevice: true, available: true };
  expect(voiceReady(ok)).toBe(true);
  expect(voiceReady({ ...ok, languages: ['ko'] })).toBe(true);
  expect(voiceReady({ ...ok, languages: ['ko-US'] })).toBe(true);
  for (const languages of [['en-KR', 'ko-KR'], ['kok-IN'], 'ko-KR', [], null, undefined, [42]]) {
    expect([languages, voiceReady({ ...ok, languages })]).toEqual([languages, false]);
  }
  expect(voiceReady({ ...ok, onDevice: false })).toBe(false);
  expect(voiceReady({ ...ok, available: false })).toBe(false);
  // 지역 대한민국(사용자 답 2026-12-01 · 설계 8.0 구멍 1)
  expect(voiceReady({ ...ok, locale: 'en_KR' })).toBe(true);
  expect(voiceReady({ ...ok, locale: 'ko_KR@calendar=gregorian' })).toBe(true);
  expect(voiceReady({ ...ok, locale: 'ko_US' })).toBe(false);
  expect(voiceReady({ ...ok, locale: undefined })).toBe(false);
});

test('REQ-508 · 넣은 뒤(TAKEN) 늦게 온 결과는 버린다 — 중간 · 최종 · 빈 결과가 와도 TAKEN 그대로이고 들은 말은 ""(끝 사건이 한 번 더 넣지 않는다)', () => {
  const put = heardText(feed(SEQ_B.slice(0, 9))); // commitNow가 넣는 글
  expect(put).toBe('소고기리 다쳤는지 확인 비행기 모드 끄고');
  const late = feed([SEQ_B[10], SEQ_B[11], [true, '']], TAKEN); // abort가 끊기 전에 줄 선 결과들
  expect(late).toBe(TAKEN);
  expect(heardText(late)).toBe('');
  // 양성 대조 — 넣은 뒤 EMPTY_HEARD로 비우는 옛 꼴은 늦은 결과를 되살린다(끝 사건이 「비행기 모드 끄고 …」를 또 넣었다)
  expect(heardText(feed([SEQ_B[10]]))).toBe('비행기 모드 끄고 Wi-Fi 가 다시 붙을 때까지 몇 초 기다립니다');
  expect(run(SEQ_B)).toBe(B_FINAL); // 새 듣기(EMPTY_HEARD에서)는 그대로
});
