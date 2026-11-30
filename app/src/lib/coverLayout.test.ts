import { columnLength, coverLayout } from './coverLayout';

// 앱 UI 개편 U3a-1 — 표지 세로 조판 짜임(언어 1.7.1 · REQ-456). 그리기(단마다 쌓은 View · 0.3 띄어쓰기 View)는 기기 U-250.
// 단을 글로 펴서 견준다 — 띄어쓰기 자리는 ' '(앞 글자 뒤 0.3자 칸)
const cols = (title: string) =>
  coverLayout(title).columns.map((c) => c.chars.map((ch, i) => (c.spaces.includes(i) ? ' ' : '') + ch).join(''));

test('REQ-456 · coverLayout — 메밀꽃 필 무렵 = [메밀꽃][필 무렵] · 하늘과 바람과 별과 시 = 0.16w 3단 [하늘과][바람과][별과 시] · 정보처리기사 필기 = [정보처리기][사 필기] · 메밀꽃 필 무렵 (큰글자책) = 꼬리를 빼고 [메밀꽃][필 무렵] · 빈 제목 = ? 0.4w', () => {
  expect(cols('메밀꽃 필 무렵')).toEqual(['메밀꽃', '필 무렵']);
  expect(coverLayout('메밀꽃 필 무렵').scale).toBe(0.2);
  expect(cols('하늘과 바람과 별과 시')).toEqual(['하늘과', '바람과', '별과 시']);
  expect(coverLayout('하늘과 바람과 별과 시').scale).toBe(0.16);
  expect(cols('정보처리기사 필기')).toEqual(['정보처리기', '사 필기']);
  expect(cols('메밀꽃 필 무렵 (큰글자책)')).toEqual(['메밀꽃', '필 무렵']);
  expect(coverLayout('')).toEqual({ columns: [{ chars: ['?'], spaces: [] }], scale: 0.4 });
  expect(coverLayout('(큰글자책)')).toEqual(coverLayout('')); // 정리하고 남는 글자가 없어도 ?
  expect(coverLayout(' !! ')).toEqual(coverLayout(''));
});

test('REQ-456 · 짜임 — 단 수가 가장 적은 것 · 그중 가장 긴 단이 가장 짧은 것 · 같으면 앞 단을 길게 · 글자 · 숫자만 남기고 라틴도 세운다(시안 자체 점검 그대로)', () => {
  expect(cols('운수 좋은 날')).toEqual(['운수', '좋은 날']); // [운수 좋은][날]은 가장 긴 단 4.3 — 3.3에 진다
  expect(cols('가나 다 라마')).toEqual(['가나 다', '라마']); // 둘 다 가장 긴 단 3.3 — 앞 단을 길게
  expect(cols('B사감과 러브레터')).toEqual(['B사감과', '러브레터']);
  expect(cols('날개')).toEqual(['날개']);
  expect(cols('1984: 개정판!')).toEqual(['1984', '개정판']);
  expect(coverLayout('메밀꽃 필 무렵').columns[1]).toEqual({ chars: ['필', '무', '렵'], spaces: [1] });
  // 넘치면 첫 글자 하나를 0.4w로 — 한 단이 5를 넘는 짜임은 내지 않는다
  // 3단 한도 6에 닿는 견본 — 5로 줄이면 16자 제목이 3단 대신 첫 글자로 떨어진다
  expect(coverLayout('가나다라마바사아자차카타파하거너').columns.map((c) => c.chars.join(''))).toEqual(['가나다라마바', '사아자차카타', '파하거너']);
  expect(coverLayout('가나다라마바사아자차카타파하거너').scale).toBe(0.16);
  const over = coverLayout('가나다라마바사아자차카타파하거너더러머버서어저');
  expect(over).toEqual({ columns: [{ chars: ['가'], spaces: [] }], scale: 0.4 });
  for (const t of ['메밀꽃필무렵가', '하늘과 바람과 별과 시', '정보처리기사 필기']) {
    const l = coverLayout(t);
    const max = l.scale === 0.2 ? 5 : 6;
    for (const c of l.columns) expect(c.chars.length + c.spaces.length * 0.3).toBeLessThanOrEqual(max);
  }
});

test('REQ-456 · 띄어쓰기는 0.3자로 센다 — 「가나다라 마」(5.3)는 한 단에 못 든다(1로 세거나 0으로 세는 견본은 잡힌다)', () => {
  expect(columnLength('가나다라 마')).toBe(5.3);
  expect(columnLength('필 무렵')).toBe(3.3);
  expect(columnLength('메밀꽃')).toBe(3);
  expect(cols('가나다라 마')).toEqual(['가나다라', '마']); // 0으로 세면 5 — 한 단에 든다
  expect(cols('가 나 다라')).toEqual(['가 나 다라']); // 1로 세면 6 — 두 단으로 나뉜다
});
