import { studyNoteHref, studyNoteRoute } from './studyNoteRoute';

test('필기 REQ-02 · 주소: 새 장 /notes/<책> · 기존 장 ?note=<id>', () => {
  expect(studyNoteHref(12)).toBe('/notes/12');
  expect(studyNoteHref(12, 70)).toBe('/notes/12?note=70');
});

test('필기 REQ-02 · 주소 읽기: 양의 정수가 아닌 책 · 장 id는 null', () => {
  expect(studyNoteRoute({ bookId: '12', note: '70' })).toEqual({ bookId: 12, noteId: 70 });
  expect(studyNoteRoute({ bookId: '12' })).toEqual({ bookId: 12, noteId: null });
  for (const bad of ['0', '-3', '1.5', 'abc', '', ' 12', '012', '1e3']) {
    expect([bad, studyNoteRoute({ bookId: bad, note: bad })]).toEqual([bad, { bookId: null, noteId: null }]);
  }
  expect(studyNoteRoute({ bookId: ['12', '13'], note: undefined })).toEqual({ bookId: null, noteId: null }); // 겹친 키
});
