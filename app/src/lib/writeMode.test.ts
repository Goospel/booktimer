// 쪽지 쓰는 모드(언어 3.4 「쓰는 모드 규칙」 넷 · 3.4b-9 I4.1 · 대안 b — 계획 U6).
import { liftOf, quoteLineLabel, writeMode, type WriteInput } from './writeMode';

const base: WriteInput = { keyboard: false, focus: null, hasQuoteField: true, picked: false, rounds: 0, waiting: false };
const at = (p: Partial<WriteInput>) => writeMode({ ...base, ...p });

test('REQ-460 · 쓰는 모드는 키보드와 포커스 칸만으로 정해진다 — 생각 포커스 = 옮긴 문장 한 줄 · 키보드 ∧ 고른 질문 = 쓰는 띠 · 받기만 하고 안 고르면 펼친 띠 · 옮긴 문장 포커스 = 펼침 · 키보드 없음 = 모두 펼침 · 칸 없는 쪽지 = none', () => {
  // 쓰는 중(고른 질문 · 생각 포커스 · 키보드) — 쓰는 띠 68 · 접힌 줄
  expect(at({ keyboard: true, focus: 'thought', picked: true, rounds: 1 })).toMatchObject({ band: 'compact', quote: 'line' });
  // 옮긴 문장 펼침(키보드 그대로) — 쓰는 띠는 그대로
  expect(at({ keyboard: true, focus: 'quote', picked: true, rounds: 1 })).toMatchObject({ band: 'compact', quote: 'full' });
  // 받았는데 안 고른 채 쓰기(B5) — 띠를 줄이지 않는다 · 옮긴 문장은 접힌다
  expect(at({ keyboard: true, focus: 'thought', picked: false, rounds: 1 })).toMatchObject({ band: 'full', quote: 'line' });
  // 그냥 쓰는 중(라운드 0 — B3)
  expect(at({ keyboard: true, focus: 'thought' })).toMatchObject({ band: 'full', quote: 'line' });
  // 키보드 없음 — 포커스가 남아 있어도 모두 펼침(키보드 내리기 뒤)
  for (const focus of ['thought', 'quote', null] as const) expect(at({ focus, picked: true, rounds: 1 })).toMatchObject({ band: 'full', quote: 'full' });
  // 책 없는 쪽지 — 옮긴 문장 칸이 없다
  expect(at({ keyboard: true, focus: 'thought', hasQuoteField: false }).quote).toBe('none');
  expect(at({ hasQuoteField: false }).quote).toBe('none');
  // 글 길이 · 치는 중은 입력에 없다 — 넣어도 같은 값(REQ-460 「글자를 치는 동안은 아무것도 바뀌지 않는다」)
  const writing = { keyboard: true, focus: 'thought', picked: true, rounds: 1 } as const;
  expect(writeMode({ ...base, ...writing, ...({ thought: '가'.repeat(900), typing: true } as object) })).toEqual(at(writing));
});

test('REQ-458 · 질문 띠 판은 받은 질문이 있거나 기다릴 때만 — 라운드 0 · 기다림 없음은 판 0(판을 늘 까는 견본은 잡힌다)', () => {
  expect(at({}).pane).toBe(false);
  expect(at({ keyboard: true, focus: 'thought' }).pane).toBe(false); // 그냥 쓰는 중도 판 0
  expect(at({ waiting: true }).pane).toBe(true);
  expect(at({ rounds: 1 }).pane).toBe(true);
  expect(at({ rounds: 3, waiting: true }).pane).toBe(true);
  // 고른 질문은 받은 질문이다 — 서버 판 없이 연 쪽지(rounds를 모른다)도 띠에 질문이 앉으면 판이 깔린다
  expect(at({ picked: true }).pane).toBe(true);
});

test('REQ-450 · 쪽지 AI 키 — 키보드가 있으면 보조 재료(채움 0) · 없으면 채움 1', () => {
  expect(at({}).aiKey).toBe('ink');
  expect(at({ rounds: 1, picked: true }).aiKey).toBe('ink');
  expect(at({ keyboard: true, focus: 'thought' }).aiKey).toBe('outline'); // 그냥 쓰는 중의 [질문 받기]
  expect(at({ keyboard: true, focus: 'quote', rounds: 1, picked: true }).aiKey).toBe('outline'); // 쓰는 중의 [꼬리 질문]
});

test('REQ-461 · 접힌 옮긴 문장 라벨은 「책에서 옮긴 문장: 」 + 전체 글 · 빈 글이면 「책에서 옮긴 문장」(말줄임 글 견본은 잡힌다)', () => {
  const q = '산허리는 온통 메밀밭이어서 피기 시작한 꽃이 소금을 뿌린 듯이 흐뭇한 달빛에 숨이 막힐 지경이다.';
  expect(quoteLineLabel(q)).toBe(`책에서 옮긴 문장: ${q}`);
  expect(quoteLineLabel(q)).not.toBe(`책에서 옮긴 문장: ${q.slice(0, 26)}…`);
  expect(quoteLineLabel('')).toBe('책에서 옮긴 문장');
  expect(quoteLineLabel('  \n')).toBe('책에서 옮긴 문장');
});

test('판 0 끌어올림 — 띠 높이 − 캡션 아래끝(onLayout y는 Layer 위 12를 이미 담는다) · 기본 글자 112 · 12 · 22 → 78(초기값과 같아 마운트 튐 0)', () => {
  expect(liftOf(112, 12, 22)).toBe(78);
  expect(liftOf(112, 12, 22)).not.toBe(66); // 위 12를 두 번 센 견본은 잡힌다
  expect(liftOf(150, 12, 44)).toBe(94); // 큰 글자 — 띠도 캡션도 자란다
  expect(liftOf(0, 12, 22)).toBeNull(); // 아직 안 쟀다
  expect(liftOf(112, 12, 0)).toBeNull();
});
