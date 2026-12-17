// 내보내기(v1 REQ-37) — 제목 + 본문뿐. 내보낸 표시는 공유 시트가 sharedAction을 돌려줄 때만.
import { Share } from 'react-native';

import { joinText, sendTurn } from './chat';
import { APP_STORE_URL, bookSourceLine, buildExport, buildNoteExport, CREDIT_KEY, creditOn, shouldMarkExported, withCredit } from './exportText';

// 1.4.0 유입(설계 2026-12-16 §5.7 · T3) — 출처 줄은 공유 시트로 내보낼 때만 · 기본 꺼짐
describe('1.4.0 응원 (설계 2026-12-16) · 출처 붙이기', () => {
  const credit = `— Hootnote에서 씀\n${APP_STORE_URL}`;

  test('REQ-12 · 출처가 꺼져 있으면 글 그대로 · 켜져 있으면 빈 줄 뒤에 「— Hootnote에서 씀」과 App Store 주소 두 줄', () => {
    const note = '「옮긴 문장」\n『데미안』 · 헤르만 헤세\n\n생각';
    for (const t of [note, '', '  들여쓴 인용\n\n\n', '\n \n']) expect(withCredit(t, false)).toBe(t); // 한 글자도 안 바뀐다
    expect(withCredit(note, true)).toBe(`${note}\n\n— Hootnote에서 씀\nhttps://apps.apple.com/kr/app/id6824505237`);
  });

  test('REQ-12 · 글 끝 빈 줄은 하나로 접고 글 앞 공백은 그대로 — 빈 글이면 출처 두 줄만', () => {
    expect(withCredit('  들여쓴 인용\n\n\n', true)).toBe(`  들여쓴 인용\n\n${credit}`);
    expect(withCredit('', true)).toBe(credit);
    expect(withCredit('\n \n', true)).toBe(credit);
  });

  test("REQ-12 · 스위치 값은 기기 칸이 '1'일 때만 켬(없으면 꺼짐)", async () => {
    const kv = (v: string | null) => ({ getItem: async (k: string) => (k === CREDIT_KEY ? v : null) });
    expect(await creditOn(kv('1'))).toBe(true);
    expect(await creditOn(kv(null))).toBe(false);
    expect(await creditOn(kv('0'))).toBe(false);
  });
});

describe('REQ-227 · 쪽지 내보내기 글자(C8 · J78)', () => {
  const question = '이 문장을 다시 읽었을 때 무엇이 먼저 떠올랐나요?';
  const full = {
    quote: '새는 알에서 나오려고 투쟁한다.', quoteSource: '『데미안』 · 헤르만 헤세', text: '알을 깨는 건 매일의 일이다.',
    bookTitle: '데미안', questions: { rounds: [{ step: 'ASK', questions: [{ text: question, anchor: null }] }] },
  };

  test('REQ-227 · 옮긴 문장 + 『책』 줄 + 빈 줄 + 생각 · AI 질문 글자 없음', () => {
    const out = buildNoteExport(full);
    expect(out).toBe('「새는 알에서 나오려고 투쟁한다.」\n『데미안』 · 헤르만 헤세\n\n알을 깨는 건 매일의 일이다.');
    expect(out).not.toContain(question);
  });

  test('REQ-227 · 책 없는 쪽지(옮긴 문장 없음)는 책 줄 없이 생각만', () => {
    expect(buildNoteExport({ quote: null, quoteSource: null, text: '빈 공간에 끄적인 글' })).toBe('빈 공간에 끄적인 글');
  });

  test('REQ-227 · 생각이 빈 쪽지는 옮긴 문장 · 책 줄만(끝 빈 줄 없음)', () => {
    expect(buildNoteExport({ ...full, text: '  ' })).toBe('「새는 알에서 나오려고 투쟁한다.」\n『데미안』 · 헤르만 헤세');
  });

  test('REQ-227 · 책 쪽지의 책 줄 = 서버 Story.sourceLine과 같은 꼴(저자가 없으면 『제목』만)', () => {
    expect(bookSourceLine({ title: '데미안', author: '헤르만 헤세' })).toBe('『데미안』 · 헤르만 헤세');
    expect(bookSourceLine({ title: '손으로 넣은 책', author: null })).toBe('『손으로 넣은 책』');
    expect(bookSourceLine({ title: '빈 저자', author: '' })).toBe('『빈 저자』');
  });
});

test('REQ-37 · 내보내는 글은 제목과 본문뿐이고 질문 기록의 글자가 없다', () => {
  const question = '익숙한 길을 벗어나 본 날, 가장 먼저 들린 것은 무엇이었나요?';
  const draft = { title: '익숙한 길에서 벗어나기', body: '퇴근길을 바꿔 본 건\n이 문장 때문이었다.', questions: { rounds: [{ questions: [{ text: question }] }] } };
  const out = buildExport(draft);
  expect(out).toBe('익숙한 길에서 벗어나기\n\n퇴근길을 바꿔 본 건\n이 문장 때문이었다.'); // 양성 대조 — 제목 · 본문은 있다
  expect(out).not.toContain(question);
  expect(buildExport({ title: null, body: '본문만' })).toBe('본문만');
  expect(buildExport({ title: '   ', body: '본문만' })).toBe('본문만');
});

test('REQ-37 · sharedAction일 때만 exported를 보낸다', () => {
  expect(shouldMarkExported({ action: Share.sharedAction })).toBe(true);
});

test('REQ-37 · dismissedAction이면 보내지 않는다', () => {
  expect(shouldMarkExported({ action: Share.dismissedAction })).toBe(false);
});

test('REQ-724 · 쪽지 내보내기에 질문 글자가 없다(참조가 있는 차례)', () => {
  const asked = '그 골목은 어땠나요?';
  const questions = { rounds: [{ step: 'ASK' as const, at: '2026-12-13T10:00:00Z', focus: null, bodyChars: 4, after: 1, questions: [{ text: asked, anchor: null }] }] };
  const doc = { turns: [{ text: '처음 생각', round: null, question: null }, { text: '세탁소 골목이 그립다', round: 0, question: 0 }], unsent: '아직 쓰는 중' };
  // 질문 기록은 쪽지에 있지만 내보내기 입력은 이은 글뿐이다(REQ-37 · R-12)
  const sent = sendTurn({ ...doc, unsent: '답' }, questions, asked); // 고른 질문에 답해 보낸 문서
  expect(buildNoteExport({ quote: null, quoteSource: null, text: joinText(sent) })).not.toContain(asked);
  const out = buildNoteExport({ quote: '옮긴 문장', quoteSource: '『데미안』 · 헤르만 헤세', text: joinText(doc) });
  expect(out).toBe('「옮긴 문장」\n『데미안』 · 헤르만 헤세\n\n처음 생각\n\n세탁소 골목이 그립다\n\n아직 쓰는 중');
  expect(out).not.toContain(asked);
});
