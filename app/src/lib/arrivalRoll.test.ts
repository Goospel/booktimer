import { arrivalSlots } from './arrivalRoll';

// 책 화면 도착 숫자 굴림(언어 3.5 줌) — 「N시간 N분 읽었어요」의 숫자만 0 → 제 값으로 한 번. 0은 한 바퀴 돌아 끝 칸(10)에 선다

test('3.5 · 도착 굴림 자리 — 숫자는 자리마다 · 0은 10 · 글은 이어 붙인 덩어리 · 다시 읽으면 원문', () => {
  const s = arrivalSlots('2시간 40분 읽었어요');
  expect(s).toEqual([
    { digit: true, to: 2 },
    { digit: false, text: '시간 ' },
    { digit: true, to: 4 },
    { digit: true, to: 10 },
    { digit: false, text: '분 읽었어요' },
  ]);
  const back = (xs: typeof s) => xs.map((x) => (x.digit ? String(x.to % 10) : x.text)).join('');
  expect(back(s)).toBe('2시간 40분 읽었어요');
  expect(back(arrivalSlots('1시간 읽었어요'))).toBe('1시간 읽었어요');
  expect(arrivalSlots('글만')).toEqual([{ digit: false, text: '글만' }]);
  expect(arrivalSlots('')).toEqual([]);
});
