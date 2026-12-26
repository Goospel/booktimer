// 올빼미 차례의 고르기(PR-H 사양 REQ-139 · REQ-221). 띠 · 시트 문구 시험(REQ-225 · 139 시트 · F1 §4.5 · REQ-393 띠)은 여백 채팅 PR-3에서 함수와 함께 은퇴했다.
import { isPicked, pickPatch } from './questions';

test('REQ-139 · 지금 답하는 질문과 글자가 같은 질문만 고른 표시를 받는다', () => {
  const q = { text: '한 정거장 앞에서 내렸을 때, 처음 눈에 들어온 것은 무엇이었나요?', anchor: '한 정거장 앞에서 내려 걸었다' };
  expect(isPicked(q, q.text)).toBe(true);
  expect(isPicked(q, '다른 질문인가요?')).toBe(false);
  expect(isPicked(q, null)).toBe(false);
});

// A1 리뷰 3 — 질문을 고르면 칸에는 focus만 간다. 입력칸 · 옮긴 문장으로 가는 키가 하나라도 생기면 AI 글자가 사람 글 자리에 들어간다(REQ-221 · D16).
test('REQ-221 · 질문 고르기 패치의 키는 focus 하나뿐이다', () => {
  const q = { text: '한 정거장 앞에서 내렸을 때, 처음 눈에 들어온 것은 무엇이었나요?', anchor: '한 정거장 앞에서 내려 걸었다' };
  expect(Object.keys(pickPatch(q))).toEqual(['focus']);
  expect(pickPatch(q)).toEqual({ focus: q.text });
});
