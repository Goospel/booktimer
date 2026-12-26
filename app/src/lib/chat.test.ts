// 여백 채팅 — 차례 모델(설계 2026-12-13-margin-owl-chat §3 PR-2 · PR-3 · §5.3).
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

import type { Question, QuestionLog, Round, Turn } from '../api/types';
import {
  aboutOf,
  askButton,
  canDictate,
  canSend,
  type ChatDoc,
  chatDoc,
  chatItems,
  composerHeight,
  composerMax,
  editHead,
  editTurn,
  hitOf,
  joinText,
  keptTurns,
  mirrorText,
  nextAi,
  noticeFor,
  openPick,
  owlView,
  sameTurns,
  sendTurn,
  togglePick,
  toolHint,
  turnA11y,
  typedOf,
  withTyped,
} from './chat';
import { shouldDiscard } from './draftSync';

const t = (text: string, round: number | null = null, question: number | null = null): Turn => ({ text, round, question });
const q = (text: string, anchor: string | null = null): Question => ({ text, anchor });
const r = (step: Round['step'], questions: Question[], p: Partial<Round> = {}): Round => ({ step, at: '2026-12-13T10:00:00Z', focus: null, bodyChars: 10, questions, ...p });
const doc = (unsent: string, ...turns: Turn[]): ChatDoc => ({ turns, unsent });

const ASK = ['장면이 겹쳤나요?', '동의하지 않는 곳은요?', '읽기 전과 달라졌나요?', '떠오른 사람이 있나요?', '다른 책과 이어지나요?', '풀리지 않은 물음은요?'].map((s) => q(s));
const FOLLOW = [q('그 골목은 어땠나요?', '세탁소 골목'), q('왜 큰길이었나요?'), q('지금도 그런가요?')];

test('REQ-712 · 옛 칸은 body가 차례 하나가 되고 첫 편집 뒤에도 옛 글이 turns에 남는다', () => {
  expect(chatDoc({ body: '옛 글 전체\n\n둘째 문단' })).toEqual(doc('', t('옛 글 전체\n\n둘째 문단')));
  expect(chatDoc({ body: '' })).toEqual(doc('')); // 빈 옛 칸 = 차례 0개(서버 NoteTurns.legacy와 같다)
  expect(chatDoc({ body: ' \n\t ' })).toEqual(doc('')); // 공백뿐인 옛 칸도 0개 — 서버는 strip한 글로 판정한다
  expect(chatDoc({ body: '입력칸 글', turns: [t('보낸 차례')] })).toEqual(doc('입력칸 글', t('보낸 차례'))); // 새 꼴 칸: body = unsent

  // 첫 편집: 화면은 칸에 늘 { body: unsent, turns }를 함께 쓴다 — 입력칸 글이 옛 글을 덮지 않는다
  const typed = withTyped(chatDoc({ body: '옛 글 전체' }), 'unsent', '새로 쓰는 글');
  const slot = { body: typed.unsent, turns: typed.turns };
  expect(slot.turns).toEqual([t('옛 글 전체')]);
  expect(joinText(chatDoc(slot))).toBe('옛 글 전체\n\n새로 쓰는 글');
});

test('REQ-713 · 이은 글이 서버 픽스처와 같다', () => {
  // NoteTurnsTest 「REQ-713 · 이은 글 픽스처 3개」와 같은 입력 · 같은 기대 문자열
  expect(joinText(doc('', t('처음 생각'), t(''), t('답 하나', 0, 0)))).toBe('처음 생각\n\n답 하나'); // ① 빈 차례
  expect(joinText(doc('  ', t('  앞뒤 공백  '), t('\n줄바꿈\n낀 답\n', 0, 1)))).toBe('앞뒤 공백\n\n줄바꿈\n낀 답'); // ② 공백
  expect(joinText(doc(' 아직 안 보낸 글 '))).toBe('아직 안 보낸 글'); // ③ unsent만
  // 서버 String.strip()은 줄바꿈 없는 공백(U+00A0)을 남긴다 — JS trim()이면 어긋난다
  expect(joinText(doc('', t(' 가')))).toBe(' 가');
});

describe('REQ-714 · 차례와 올빼미 차례를 한 줄로', () => {
  const kinds = (items: ReturnType<typeof chatItems>) => items.map((i) => (i.kind === 'turn' ? `t${i.index}` : `o${i.round}`));

  test('REQ-714 · 차례 · 라운드를 after대로 한 줄로 세운다', () => {
    const d = doc('쓰는 중', t('처음'), t('답', 0, 1), t('이어 답', 1, 0));
    const rounds = [r('ASK', ASK, { after: 1 }), r('FOLLOW', FOLLOW, { after: 2 }), r('FOLLOW', FOLLOW, { after: 3 })];
    expect(kinds(chatItems(d, rounds))).toEqual(['t0', 'o0', 't1', 'o1', 't2', 'o2']);
    // after 0 = 첫 차례 앞 · 차례 수보다 크면 끝으로 자른다
    expect(kinds(chatItems(doc('', t('답', 0, 0)), [r('ASK', ASK, { after: 0 }), r('FOLLOW', FOLLOW, { after: 9 })]))).toEqual(['o0', 't0', 'o1']);
  });

  test('REQ-714 · 옛 라운드는 bodyChars로 앞뒤를 정한다', () => {
    const rounds = [r('ASK', ASK, { bodyChars: 0 }), r('FOLLOW', FOLLOW, { bodyChars: 40, after: null })];
    expect(kinds(chatItems(doc('', t('옛 글 전체')), rounds))).toEqual(['o0', 't0', 'o1']);
  });

  test('REQ-714 · 빈 차례는 그리지 않는다', () => {
    expect(kinds(chatItems(doc('', t('처음'), t(''), t('  \n'), t('넷째')), []))).toEqual(['t0', 't3']);
  });

  test('REQ-714 · 기록에 없는 참조는 참조 없음으로 그린다', () => {
    const d = doc('', t('처음'), t('라운드 밖', 5, 0), t('질문 번호 밖', 0, 6), t('맞는 참조', 0, 5));
    const labels = chatItems(d, [r('ASK', ASK, { after: 1 })]).flatMap((i) => (i.kind === 'turn' ? [i.label] : []));
    expect(labels).toEqual(['처음 생각', '이어 쓴 생각', '이어 쓴 생각', '답 1']);
  });
});

test('REQ-721 · 차례 라벨과 답 번호', () => {
  const rounds = [r('ASK', ASK, { after: 1 }), r('FOLLOW', FOLLOW, { after: 2 }), r('FOLLOW', FOLLOW, { after: 4 })];
  const labels = (d: ChatDoc) => chatItems(d, rounds).flatMap((i) => (i.kind === 'turn' ? [i.label] : []));
  // 지운 답(빈 차례)은 세지 않는다 — 보이는 답만 센다
  expect(labels(doc('', t('처음'), t('답', 0, 1), t('이어'), t('', 1, 0), t('둘째 답', 2, 1)))).toEqual(['처음 생각', '답 1', '이어 쓴 생각', '답 2']);
  // 옮긴 문장만 있고 처음 차례가 답이면 「답 1」(REQ-734의 뜻)
  expect(labels(doc('', t('답', 0, 0), t('이어')))).toEqual(['답 1', '이어 쓴 생각']);
  // 처음 생각까지 지웠으면 다음 차례는 「처음 생각」을 받지 않는다(§7)
  expect(labels(doc('', t(''), t('이어')))).toEqual(['이어 쓴 생각']);
});

describe('REQ-715 · 올빼미 말풍선에 보일 질문(Q5 (나))', () => {
  const d = doc('', t('처음'));

  test('REQ-715 · ASK는 3개 · FOLLOW는 1개 · 지난 라운드는 답한 질문을 보인다', () => {
    const one: QuestionLog = { rounds: [r('ASK', ASK, { after: 1 })] };
    // 마지막 ASK · 고르기 전 — 앞 3개 + 「다른 질문 3개」
    expect(owlView(one, 0, d, null)).toEqual({ choices: ASK.slice(0, 3), shown: null, others: ASK.slice(3), pickable: true });
    // 고른 뒤 — 고른 것 + 「다른 질문 5개」
    expect(owlView(one, 0, d, ASK[4].text)).toEqual({ choices: null, shown: ASK[4], others: [ASK[0], ASK[1], ASK[2], ASK[3], ASK[5]], pickable: true });

    const two: QuestionLog = { rounds: [r('ASK', ASK, { after: 1 }), r('FOLLOW', FOLLOW, { after: 2 })] };
    const answered = doc('', t('처음'), t('답', 0, 4));
    // 마지막 FOLLOW — 첫 질문(또는 고른 질문) + 「다른 질문 2개」
    expect(owlView(two, 1, answered, null)).toEqual({ choices: null, shown: FOLLOW[0], others: FOLLOW.slice(1), pickable: true });
    expect(owlView(two, 1, answered, FOLLOW[2].text)).toEqual({ choices: null, shown: FOLLOW[2], others: FOLLOW.slice(0, 2), pickable: true });
    // 지난 라운드 — 답한 질문 · 고르기 없음
    expect(owlView(two, 0, answered, null)).toEqual({ choices: null, shown: ASK[4], others: [ASK[0], ASK[1], ASK[2], ASK[3], ASK[5]], pickable: false });
    // 답이 없는 지난 라운드 — 첫 질문
    expect(owlView(two, 0, d, null)).toEqual({ choices: null, shown: ASK[0], others: ASK.slice(1), pickable: false });
    // 질문 0개 — 줄이 없다
    expect(owlView({ rounds: [r('FOLLOW', [])] }, 0, d, null)).toEqual({ choices: null, shown: null, others: [], pickable: true });
  });
});

test('REQ-726 · 지난 라운드는 고를 수 없고 다시 누르면 풀린다', () => {
  const log: QuestionLog = { rounds: [r('ASK', ASK, { after: 1 }), r('FOLLOW', FOLLOW, { after: 2 })] };
  expect(owlView(log, 0, doc('', t('처음')), null).pickable).toBe(false);
  expect(owlView(log, 1, doc('', t('처음')), null).pickable).toBe(true);
  expect(togglePick(FOLLOW[1], null)).toEqual({ focus: FOLLOW[1].text });
  expect(togglePick(FOLLOW[1], FOLLOW[0].text)).toEqual({ focus: FOLLOW[1].text });
  expect(togglePick(FOLLOW[1], FOLLOW[1].text)).toEqual({ focus: null }); // 고른 질문을 다시 누르면 풀린다
});

test('REQ-715 · 다시 열면 아직 답하지 않은 마지막 꼬리 질문의 첫 질문을 고른다', () => {
  const ask = r('ASK', ASK, { after: 1 });
  const log: QuestionLog = { rounds: [ask, r('FOLLOW', FOLLOW, { after: 2 })] };
  const waiting = doc('쓰던 글', t('처음'), t('답', 0, 1));
  expect(openPick(log, waiting, null)).toBe(FOLLOW[0].text); // 고른 기록이 없는 기기 · 앱을 다시 켠 뒤
  expect(openPick(log, waiting, ASK[1].text)).toBe(FOLLOW[0].text); // 옛 focus가 지난 라운드 글자
  expect(openPick(log, waiting, FOLLOW[1].text)).toBe(FOLLOW[1].text); // 그 라운드의 둘째를 골라 두었다
  expect(openPick(log, doc('', ...waiting.turns, t('')), null)).toBe(FOLLOW[0].text); // 지운 답(빈 차례)은 답이 아니다
  // 답했거나 · 참조 없이 이어 썼으면 그대로
  expect(openPick(log, doc('', ...waiting.turns, t('꼬리에 답', 1, 0)), null)).toBeNull();
  expect(openPick(log, doc('', ...waiting.turns, t('이어 씀')), null)).toBeNull();
  // ASK는 미리 고르지 않는다 · 라운드 0(오프라인에서 사본도 없음 포함) · 질문 0개
  expect(openPick({ rounds: [ask] }, doc('', t('처음')), null)).toBeNull();
  expect(openPick({ rounds: [ask] }, doc('', t('처음')), ASK[4].text)).toBe(ASK[4].text);
  expect(openPick({ rounds: [] }, waiting, null)).toBeNull();
  expect(openPick({ rounds: [r('FOLLOW', [], { after: 2 })] }, waiting, null)).toBeNull();
});

test('REQ-716 · 이어진 질문 줄은 구절이 사라져도 남고 밑줄은 바로 앞 차례에 있을 때만(지난 FOLLOW에도 줄 · ASK는 없음)', () => {
  const log: QuestionLog = { rounds: [r('ASK', ASK, { after: 1 }), r('FOLLOW', FOLLOW, { after: 2 })] };
  const d = doc('', t('출근길에 늘 큰길로만'), t('초등학교 뒤 세탁소 골목이 그립다', 0, 1));
  expect(aboutOf(log, 1, d, null)).toBe('세탁소 골목');
  expect(hitOf(log, d, null)).toEqual({ turn: 1, start: 7, end: 13 });
  // 고쳐서 구절이 사라짐 — 줄은 남고(질문이 나온 까닭 · 사용자 결정 ③) 밑줄만 없다
  const edited = editTurn(d, 1, '초등학교 뒤 골목이 그립다');
  expect(aboutOf(log, 1, edited, null)).toBe('세탁소 골목');
  expect(hitOf(log, edited, null)).toBeNull();
  // 구절이 바로 앞 차례가 아니라 더 앞 차례에만 — 줄은 있고 밑줄은 없다
  const earlier = doc('', t('세탁소 골목'), t('큰길 이야기', 0, 1));
  expect(aboutOf(log, 1, earlier, null)).toBe('세탁소 골목');
  expect(hitOf(log, earlier, null)).toBeNull();
  // 보이는 질문의 anchor가 없다
  expect(aboutOf(log, 1, d, FOLLOW[1].text)).toBeNull();
  expect(hitOf(log, d, FOLLOW[1].text)).toBeNull();
  // ASK 라운드엔 줄이 없다 · 마지막 라운드가 ASK면 밑줄도 없다
  expect(aboutOf(log, 0, d, null)).toBeNull();
  const askLast: QuestionLog = { rounds: [r('ASK', [q('세탁소 골목은요?', '세탁소 골목')], { after: 1 })] };
  expect(aboutOf(askLast, 0, doc('', t('세탁소 골목')), null)).toBeNull();
  expect(hitOf(askLast, doc('', t('세탁소 골목')), null)).toBeNull();
  // 뒤에 FOLLOW 라운드가 있어도 앞 ASK 라운드(anchor 있음)엔 줄이 없다 — 「라운드가 있으면 줄」로 넓히면 잡힌다(리뷰 minor)
  const askThenFollow: QuestionLog = { rounds: [r('ASK', [q('세탁소 골목은요?', '세탁소 골목')], { after: 1 }), r('FOLLOW', [q('그 골목은 어땠나요?', '골목')], { after: 2 })] };
  expect(aboutOf(askThenFollow, 0, doc('', t('세탁소 골목'), t('골목 이야기', 0, 0)), null)).toBeNull();
  // 바로 앞 보이는 차례 — 사이의 빈 차례는 건너뛴다
  expect(hitOf({ rounds: [r('ASK', ASK, { after: 1 }), r('FOLLOW', FOLLOW, { after: 3 })] }, doc('', t('처음'), t('세탁소 골목이에요', 0, 1), t('')), null)).toEqual({ turn: 1, start: 0, end: 6 });
  // 지난 FOLLOW 라운드에도 줄(Q6 (나) — 답한 질문의 anchor) · 밑줄은 마지막 라운드 것만
  const three: QuestionLog = { rounds: [r('ASK', ASK, { after: 1 }), r('FOLLOW', FOLLOW, { after: 2 }), r('FOLLOW', [q('그분은 어떤 분이었나요?', '아저씨')], { after: 3 })] };
  const d3 = doc('', t('출근길에 늘 큰길로만'), t('초등학교 뒤 세탁소 골목이 그립다', 0, 1), t('세탁소 아저씨가 계셨으면', 1, 0));
  expect(aboutOf(three, 1, d3, null)).toBe('세탁소 골목');
  expect(aboutOf(three, 2, d3, null)).toBe('아저씨');
  expect(hitOf(three, d3, null)).toEqual({ turn: 2, start: 4, end: 7 });
});

describe('REQ-717 · 보내기', () => {
  const log: QuestionLog = { rounds: [r('ASK', ASK, { after: 1 })] };
  const d = doc('세탁소 골목이 그립다', t('처음 생각'));
  // 단언: 보낸 차례 글 = 친 글 그대로 · 어느 차례에도 질문 글자가 없다
  const clean = (send: typeof sendTurn, focus: string) => {
    const out = send(d, log, focus);
    return out.turns.at(-1)?.text === d.unsent && out.turns.every((x) => !x.text.includes(focus));
  };

  test('REQ-717 · 보낸 차례 글은 친 글뿐이고 질문은 참조로만 간다(질문을 붙인 견본은 잡힌다)', () => {
    expect(sendTurn(d, log, ASK[2].text)).toEqual(doc('', t('처음 생각'), t('세탁소 골목이 그립다', 0, 2)));
    expect(clean(sendTurn, ASK[2].text)).toBe(true);
    // 양성 대조 — 질문 글자를 차례 글에 붙이는 변종은 같은 단언에서 떨어진다
    const glued: typeof sendTurn = (x, l, f) => {
      const out = sendTurn(x, l, f);
      return { ...out, turns: [...out.turns.slice(0, -1), { ...out.turns[out.turns.length - 1], text: `${f}\n${x.unsent}` }] };
    };
    expect(clean(glued, ASK[2].text)).toBe(false);
  });

  test('REQ-717 · 참조는 마지막 라운드에서만 · 없으면 null · 공백뿐이면 그대로', () => {
    const two: QuestionLog = { rounds: [r('ASK', ASK, { after: 1 }), r('FOLLOW', FOLLOW, { after: 1 })] };
    expect(sendTurn(d, two, ASK[0].text).turns.at(-1)).toEqual(t('세탁소 골목이 그립다')); // 지난 라운드 질문은 참조하지 않는다
    expect(sendTurn(d, two, FOLLOW[1].text).turns.at(-1)).toEqual(t('세탁소 골목이 그립다', 1, 1));
    expect(sendTurn(d, log, null).turns.at(-1)).toEqual(t('세탁소 골목이 그립다'));
    const blank = doc(' \n ', t('처음 생각'));
    expect(sendTurn(blank, log, ASK[0].text)).toBe(blank);
  });
});

test('REQ-718 · 다음 질문 단계와 부르지 않는 이유', () => {
  const ok = { rounds: 0, consent: true, offline: false, remainingToday: 5, quote: '옮긴 문장', text: '' };
  expect(nextAi(ok)).toEqual({ step: 'ASK' });
  expect(nextAi({ ...ok, quote: null, text: '' })).toEqual({ reason: 'nothing' });
  expect(nextAi({ ...ok, quote: null, text: '짧은 생각' })).toEqual({ step: 'ASK' }); // ASK는 재료만 있으면 된다
  expect(nextAi({ ...ok, rounds: 1, text: '가'.repeat(29) })).toEqual({ reason: 'short' });
  expect(nextAi({ ...ok, rounds: 1, text: `  ${'가'.repeat(30)}  ` })).toEqual({ step: 'FOLLOW' });
  expect(nextAi({ ...ok, consent: false })).toEqual({ reason: 'consent' });
  expect(nextAi({ ...ok, rounds: 8, text: '가'.repeat(40) })).toEqual({ reason: 'full' });
  expect(nextAi({ ...ok, offline: true })).toEqual({ reason: 'offline' });
  expect(nextAi({ ...ok, remainingToday: 0 })).toEqual({ reason: 'today' });
});

describe('REQ-719 · 지난 차례 고치기', () => {
  const d = doc('아직 쓰는 중', t('처음'), t('답', 0, 1));

  test('REQ-719 · 지난 차례 고치기는 그 차례만 바꾸고 보내지 않은 글을 지킨다', () => {
    expect(editTurn(d, 1, '고친 답')).toEqual(doc('아직 쓰는 중', t('처음'), t('고친 답', 0, 1)));
    expect(d).toEqual(doc('아직 쓰는 중', t('처음'), t('답', 0, 1))); // 원본은 그대로(새 객체)
    expect(withTyped(d, 1, '고친 답')).toEqual(editTurn(d, 1, '고친 답'));
    expect(withTyped(d, 'unsent', '더 씀')).toEqual(doc('더 씀', t('처음'), t('답', 0, 1)));
    expect([typedOf(d, 'unsent', '옮긴'), typedOf(d, 1, '옮긴'), typedOf(d, 'quote', '옮긴')]).toEqual(['아직 쓰는 중', '답', '옮긴']);
  });

  test('REQ-719 · 비우고 완료하면 묻고 취소면 되돌린다', () => {
    const emptied = editTurn(d, 1, '');
    expect(emptied.turns).toHaveLength(2); // 목록은 줄지 않는다 — 라운드 after와 번호가 어긋나지 않게
    expect(typedOf(emptied, 1, '')).toBe(''); // 화면이 지우기 확인을 띄우는 조건
    expect(editTurn(emptied, 1, '답')).toEqual(d); // 「취소」 = 원래 글로
  });
});

test('REQ-720 · 입력칸 상한은 이은 글 기준', () => {
  const d = doc('다'.repeat(10), t('가'.repeat(100)), t('나'.repeat(50)));
  expect(composerMax(d, 'unsent', 10_000)).toBe(10_000 - (100 + 2 + 50) - 2);
  expect(composerMax(d, 0, 10_000)).toBe(10_000 - (50 + 2 + 10) - 2);
  expect(composerMax(doc('abc'), 'unsent', 10_000)).toBe(10_000); // 나머지가 없으면 빈 줄도 없다
  expect(composerMax(doc('x'.repeat(20), t('가'.repeat(9_990))), 'unsent', 10_000)).toBe(20); // 지금 칸 글보다 작아지지 않는다
});

describe('REQ-722 · 차례 대조', () => {
  test('REQ-722 · sameTurns는 엄격하다', () => {
    expect(sameTurns(undefined, undefined)).toBe(true);
    expect(sameTurns([t('a')], undefined)).toBe(false);
    expect(sameTurns(undefined, [])).toBe(false);
    expect(sameTurns([t('a', 0, 1)], JSON.parse(JSON.stringify([t('a', 0, 1)])))).toBe(true); // 따로 읽은 같은 차례
    expect(sameTurns([t('a', 0, 1)], [t('a ', 0, 1)])).toBe(false);
    expect(sameTurns([t('a', 0, 1)], [t('a', 0, 2)])).toBe(false);
    expect(sameTurns([t('a', 0, 1)], [t('a')])).toBe(false);
    expect(sameTurns([t('a')], [t('a'), t('')])).toBe(false);
  });

  test('REQ-722 · 서버가 지운 참조는 불일치가 아니다', () => {
    const sent = [t(' 처음 '), t('답', 3, 1)];
    expect(keptTurns(sent, [t('처음'), t('답')])).toBe(sent); // 공백만 걷음 · 서버만 null
    expect(keptTurns(sent, [t('처음'), t('다른 답')])).toEqual([t('처음'), t('다른 답')]);
    expect(keptTurns(sent, [t('처음'), t('답', 0, 0)])).toEqual([t('처음'), t('답', 0, 0)]); // 다른 참조는 서버
    expect(keptTurns(sent, [t('처음')])).toEqual([t('처음')]); // 길이가 다르면 서버
    expect(keptTurns([t('답')], [t('답', 0, 0)])).toEqual([t('답', 0, 0)]); // 서버만 참조가 있으면 서버
  });
});

// ── PR-3 화면이 쓰는 판정(설계 §5.3 · §8 PR-3 2단계) ──

test('REQ-731 · 기다리는 동안 보내기는 꺼진다', () => {
  expect(canSend({ typed: '보낼 생각', waiting: false, target: 'unsent' })).toBe(true);
  expect(canSend({ typed: '보낼 생각', waiting: true, target: 'unsent' })).toBe(false); // 입력은 되지만 보내기는 꺼짐
  expect(canSend({ typed: ' \n ', waiting: false, target: 'unsent' })).toBe(false); // 공백뿐(sendTurn이 그대로 돌려주는 글)
  expect(canSend({ typed: '고치는 답', waiting: false, target: 0 })).toBe(false); // 고치는 중엔 보내기가 없다
  expect(canSend({ typed: '옮긴 문장', waiting: false, target: 'quote' })).toBe(false);
});

// 도구 줄 힌트(설계 §5.4 문구 표) — 동의는 사용자 단위라 새 쪽지도 재료 응답으로 안다(리뷰: 새 쪽지 미동의에 「물어요」를 약속하던 회귀)
test('§5.4 · 도구 줄 힌트 — 동의 · 남은 라운드 · 하루 몫 · 오프라인 · 고치는 중', () => {
  const base = { editing: false, consent: true, offline: false, rounds: 0, remainingToday: 10 };
  const ASKS = '보내면 올빼미가 이어서 물어요';
  const APPEND = '보내면 쪽지에 이어 붙어요';
  expect(toolHint(base)).toBe(ASKS);
  expect(toolHint({ ...base, rounds: 7, remainingToday: 1 })).toBe(ASKS);
  expect(toolHint({ ...base, consent: false })).toBe(APPEND); // 새 사용자 기본(opt-in)
  expect(toolHint({ ...base, rounds: 8 })).toBe(APPEND);
  expect(toolHint({ ...base, remainingToday: 0 })).toBe(APPEND);
  expect(toolHint({ ...base, offline: true })).toBe(APPEND);
  expect(toolHint({ ...base, editing: true })).toBe('고친 내용은 바로 저장돼요');
  expect(toolHint({ ...base, editing: true, consent: false })).toBe('고친 내용은 바로 저장돼요');
});

test('REQ-732 · 남은 횟수 알림 문구', () => {
  expect(noticeFor({ rounds: 5, remainingToday: 10 })).toBeNull();
  expect(noticeFor({ rounds: 6, remainingToday: 10 })).toBe('올빼미가 2번 더 물을 수 있어요');
  expect(noticeFor({ rounds: 7, remainingToday: 10 })).toBe('올빼미가 1번 더 물을 수 있어요');
  expect(noticeFor({ rounds: 8, remainingToday: 10 })).toBe('이 쪽지에서 받을 질문을 다 받았어요 — 이제 이어 쓰기만 돼요');
  expect(noticeFor({ rounds: 2, remainingToday: 4 })).toBeNull();
  expect(noticeFor({ rounds: 2, remainingToday: 3 })).toBe('오늘 올빼미에게 3번 더 물을 수 있어요');
  expect(noticeFor({ rounds: 8, remainingToday: 1 })).toBe('이 쪽지에서 받을 질문을 다 받았어요 — 이제 이어 쓰기만 돼요'); // 쪽지 상한이 먼저
});

describe('REQ-733 · 734 · 「질문 받기」 단추', () => {
  const base = { rounds: 0, consent: true, offline: false, remainingToday: 10, quote: null as string | null, text: '', typed: '' };
  const long = '처음 생각을 길게 적어 두었다 — 서른 글자는 넘게 써야 꼬리 질문이 온다';

  test('REQ-733 · 동의 전엔 보내도 부르지 않는다 — 단추로만 동의 시트로 간다', () => {
    const d = doc('', t(long));
    expect(nextAi({ ...base, consent: false, text: joinText(d) })).toEqual({ reason: 'consent' });
    expect(askButton(d, [], { ...base, consent: false, text: joinText(d) })).toEqual({ label: '질문 받기', enabled: true, hint: null });
  });

  test('REQ-734 · 옮긴 문장만 있을 때 질문 받기가 보이고 첫 차례가 답이 된다', () => {
    const empty = doc('');
    expect(askButton(empty, [], { ...base, quote: '골목은 지름길이 아니라 머무는 자리였다.' })).toEqual({ label: '질문 받기', enabled: true, hint: null });
    expect(askButton(empty, [], base)).toBeNull(); // 아무것도 없으면 단추 없음
    expect(askButton(doc('치는 중'), [], { ...base, quote: '옮긴 문장', typed: '치는 중' })).toBeNull(); // 입력칸에 글이 있으면 보내기가 먼저
    // ASK(after 0)를 받고 고른 질문에 쓴 첫 차례 = 「답 1」
    const asked = { rounds: [r('ASK', ASK, { after: 0 })] };
    const sent = sendTurn(doc('세탁소 골목'), asked, ASK[0].text);
    expect(chatItems(sent, asked.rounds)).toEqual([{ kind: 'owl', round: 0 }, { kind: 'turn', index: 0, label: '답 1' }]);
  });

  test('REQ-734 · 마지막 항목이 내 차례이고 입력칸이 비었을 때만 · 라운드가 있으면 꼬리 질문 받기', () => {
    const answered = doc('', t('처음'), t(long, 0, 0));
    const one = [r('ASK', ASK, { after: 1 })];
    expect(askButton(answered, one, { ...base, rounds: 1, text: joinText(answered) })).toEqual({ label: '꼬리 질문 받기', enabled: true, hint: null });
    expect(askButton(doc('', t('처음')), one, { ...base, rounds: 1, text: '처음' })).toBeNull(); // 마지막이 올빼미
    expect(askButton(answered, one, { ...base, rounds: 1, text: joinText(answered), typed: '더 쓰는 중' })).toBeNull();
  });

  test('REQ-718 · 꺼진 이유는 힌트로 — 30자 미만 · 오프라인 · 8번이면 단추 없음', () => {
    const d = doc('', t('처음'), t('짧은 답', 0, 0));
    const one = [r('ASK', ASK, { after: 1 })];
    expect(askButton(d, one, { ...base, rounds: 1, text: joinText(d) })).toEqual({ label: '꼬리 질문 받기', enabled: false, hint: '생각을 한두 문장 더 보내면 올빼미가 이어서 물어요' });
    expect(askButton(d, one, { ...base, rounds: 1, offline: true, text: joinText(d) })).toEqual({ label: '꼬리 질문 받기', enabled: false, hint: '인터넷에 연결된 뒤 쪽지를 다시 열면 켜져요' });
    const eight = Array.from({ length: 8 }, (_, k) => r('FOLLOW', FOLLOW, { after: k + 1 }));
    const full = doc('', t('처음'), ...eight.map((_, k) => t(long, k, 0)));
    expect(askButton(full, eight, { ...base, rounds: 8, text: joinText(full) })).toBeNull(); // 알림 줄이 말한다
    // 동의 없음 + 30자 미만이면 동의 시트로 보내지 않는다 — 동의해도 못 부르는 단계다
    expect(askButton(d, one, { ...base, rounds: 1, consent: false, text: joinText(d) })).toEqual({ label: '꼬리 질문 받기', enabled: false, hint: '생각을 한두 문장 더 보내면 올빼미가 이어서 물어요' });
  });
});

test('REQ-736 · 차례 라벨은 라벨과 글 · 힌트는 입력칸에서 이어 써요', () => {
  expect(turnA11y('답 1', '세탁소 골목')).toEqual({ label: '답 1, 세탁소 골목', hint: '입력칸에서 이어 써요' });
  expect(turnA11y('처음 생각', '큰길로만 다녔다')).toEqual({ label: '처음 생각, 큰길로만 다녔다', hint: '입력칸에서 이어 써요' });
});

test('REQ-737 · 말로 쓰기는 입력칸 끝에 붙고 옮긴 문장 칸에선 꺼진다', () => {
  expect(canDictate('unsent')).toBe(true);
  expect(canDictate(2)).toBe(true);
  expect(canDictate('quote')).toBe(false);
});

test('REQ-747 · 차례만 있고 입력칸이 빈 쪽지는 버리지 않는다', () => {
  const d = doc('', t('보낸 생각'));
  expect(shouldDiscard({ title: '', body: joinText(d), rounds: 0 })).toBe(false);
  expect(shouldDiscard({ title: '', body: d.unsent, rounds: 0 })).toBe(true); // 양성 대조 — unsent만 보면 버린다
  expect(shouldDiscard({ title: '', body: joinText(doc('')), rounds: 0 })).toBe(true);
});

test('REQ-749 · 고치는 중 머리 줄은 차례 라벨뿐이고 질문 글자가 없다(질문을 넣은 견본은 잡힌다)', () => {
  const rounds = [r('ASK', ASK, { after: 1 })];
  const d = doc('쓰는 중', t('처음'), t('답', 0, 1));
  expect(editHead(d, rounds, 1, '답')).toBe('답 1 고치는 중');
  expect(editHead(d, rounds, 0, '처음')).toBe('처음 생각 고치는 중');
  expect(editHead(d, rounds, 'quote', '')).toBe('책에서 옮긴 문장 고치는 중');
  expect(editHead(d, rounds, 'unsent', '')).toBeNull();
  // 고치다 글을 다 지워도 라벨은 그대로(설계 §7)
  expect(editHead(editTurn(d, 1, ''), rounds, 1, '답')).toBe('답 1 고치는 중');
  expect(editHead(editTurn(d, 0, ' \n'), rounds, 0, '처음')).toBe('처음 생각 고치는 중');
  const leaks = (h: string | null) => ASK.some((x) => (h ?? '').includes(x.text));
  expect(leaks(editHead(d, rounds, 1, '답'))).toBe(false);
  expect(leaks(`${ASK[1].text} — 답 1 고치는 중`)).toBe(true); // 양성 대조
});

test('REQ-735 · U-490 · 입력칸 높이는 내용 높이를 따라 44 ~ 156 사이로 자라고, 고치는 중엔 상한이 없다', () => {
  expect(composerHeight(null, false)).toBe(44); // 아직 안 잼 = 한 줄 칸
  expect(composerHeight(0, false)).toBe(44);
  expect(composerHeight(41, false)).toBe(44); // 44 아래 높이 → 누름 자리 최소(거울 글 1줄은 28+10+12=50 — 빈 글도 RN Text는 한 줄로 잰다)
  expect(composerHeight(78, false)).toBe(78); // 3줄 → 그대로
  expect(composerHeight(156, false)).toBe(156);
  expect(composerHeight(400, false)).toBe(156); // 넘치면 156에서 멈추고 칸 안 스크롤(큰 글자도 같은 상한 — U-494)
  expect(composerHeight(400, true)).toBeUndefined(); // 고치는 중 = flex: 1(REQ-749)
  expect(composerHeight(null, true)).toBeUndefined();
});

test('U-490 · 거울 글은 입력칸 글 그대로 — 끝 줄바꿈에만 공백을 붙여 빈 끝 줄 높이도 잰다', () => {
  expect(mirrorText('')).toBe('');
  expect(mirrorText('한 줄')).toBe('한 줄');
  expect(mirrorText('가\n나')).toBe('가\n나'); // 가운데 줄바꿈은 그대로
  expect(mirrorText('가\n')).toBe('가\n ');
  expect(mirrorText('가\n\n')).toBe('가\n\n ');
});
