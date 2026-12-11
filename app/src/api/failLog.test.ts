// 개발 빌드 실패 한 줄(로그·관측성 1차 PR-F · REQ-640~644). 금지 표 REQ-348 경로 행이 이 파일도 훑는다 — 대시보드 경로 글자는 쓰지 않는다.
import { type Fail, failLine, logFail, pathShape } from './failLog';

const RID = '0123456789abcdef';
const res = (status: number, rid?: string) => ({ status, headers: new Headers(rid === undefined ? {} : { 'X-Request-Id': rid }) });
// 설계 §5.3 꼴 정규식 — 이 밖의 글자는 줄에 실릴 수 없다
const LINE =
  /^\[api\] fail kind=(timeout|network|auth|http|parse) (GET|POST|PUT|DELETE) (\/(\{id\}|[a-z]+(-[a-z]+)*)?)* status=(\d{3}|-) rid=([0-9a-f]{16}|-) cause=([A-Za-z]\w{0,39}|-)$/;

test('REQ-640 · 실패 종류 다섯이 고정 꼴 한 줄로 — 종류마다 리터럴과 같다', () => {
  const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
  expect(failLine({ kind: 'timeout', method: 'GET', path: '/api/app/margins/7', cause: abort })).toBe(
    '[api] fail kind=timeout GET /api/app/margins/{id} status=- rid=- cause=AbortError',
  );
  expect(failLine({ kind: 'network', method: 'GET', path: '/api/books', cause: new Error('fetch failed: x') })).toBe(
    '[api] fail kind=network GET /api/books status=- rid=- cause=Error',
  );
  expect(failLine({ kind: 'auth', method: 'GET', path: '/api/books', response: res(401, RID) })).toBe(
    `[api] fail kind=auth GET /api/books status=401 rid=${RID} cause=-`,
  );
  expect(failLine({ kind: 'http', method: 'PUT', path: '/api/app/margins/70', response: res(409, RID) })).toBe(
    `[api] fail kind=http PUT /api/app/margins/{id} status=409 rid=${RID} cause=-`,
  );
  expect(failLine({ kind: 'parse', method: 'GET', path: '/api/books', response: res(200, RID), cause: new SyntaxError('bad') })).toBe(
    `[api] fail kind=parse GET /api/books status=200 rid=${RID} cause=SyntaxError`,
  );
});

test('REQ-641 · 경로 틀 — 쿼리 · 조각을 떼고 숫자(여럿 · 음수) · 인코딩된 글 · 토큰 꼴 마디는 {id}, 소문자 낱말은 그대로, 끝 슬래시 보존', () => {
  const cases: [string, string][] = [
    ['/api/books/search?q=%EB%B9%84%EB%B0%80', '/api/books/search'],
    ['/api/app/margins?book=none', '/api/app/margins'],
    ['/api/x#frag', '/api/x'],
    ['/api/x/1/y/22/z/333', '/api/x/{id}/y/{id}/z/{id}'],
    ['/api/books/12/', '/api/books/{id}/'],
    ['/api/app/books/-1/margins', '/api/app/books/{id}/margins'],
    ['/api/tags/%EB%B9%84%EB%B0%80', '/api/tags/{id}'],
    ['/api/u/tok-SECRET-123', '/api/u/{id}'],
    ['/api/u/Secret', '/api/u/{id}'], // 영문자만인 대문자 마디 — WORD에 /i가 붙으면 빨갛다(리뷰 M2d)
    ['/api/app/auth/kakao', '/api/app/auth/kakao'],
    ['/api/app/ai-consent', '/api/app/ai-consent'],
  ];
  expect(cases.map(([p]) => pathShape(p))).toEqual(cases.map(([, want]) => want));
});

test('REQ-642 · 요청 ID는 16자 소문자 hex만 — 없음 · 대문자 · 15자 · 17자 · 공백은 -', () => {
  const rid = (r?: string) => failLine({ kind: 'http', method: 'GET', path: '/api/books', response: res(500, r) }).match(/rid=(\S+)/)?.[1];
  expect(rid(RID)).toBe(RID);
  expect([undefined, '0123456789ABCDEF', RID.slice(1), `${RID}0`, '01234567 9abcdef'].map(rid)).toEqual(['-', '-', '-', '-', '-']);
});

test('REQ-643 · 토큰 · 쿼리 값 · 예외 메시지 · 헤더 쓰레기를 심어도 줄에 없고 늘 고정 꼴이다(심은 값이 든 줄은 검사가 잡는다)', () => {
  const MARKS = ['tok-', 'SECRET', '비밀', '%EB', 'q=', '?', '#', 'Bearer', 'https'];
  const leaks = (s: string) => MARKS.filter((m) => s.includes(m));
  const line = failLine({
    kind: 'network',
    method: 'GET',
    path: '/api/u/tok-SECRET-123/books/search?q=%EB%B9%84%EB%B0%80#Bearer',
    response: { status: 500, headers: new Headers({ 'X-Request-Id': 'Bearer SECRET' }) },
    cause: Object.assign(new TypeError('SECRET https://booktimer.app/api/books/search?q=비밀'), { name: 'Type Error 비밀' }),
  });
  expect(line).toBe('[api] fail kind=network GET /api/u/{id}/books/search status=500 rid=- cause=-');
  expect(leaks(line)).toEqual([]);
  expect(line).toMatch(LINE);
  // 양성 대조 — 검사가 심은 값을 실제로 잡는다
  expect(leaks(`${line} tok-SECRET-123`)).not.toEqual([]);
  expect(LINE.test(`${line} body=x`)).toBe(false);
});

test('REQ-643 · 예외 이름은 식별자 꼴만 — 문자열 · null · 공백 · 한글 · 41자 · 숫자 이름은 -', () => {
  const cause = (c: unknown) => failLine({ kind: 'network', method: 'GET', path: '/api/books', cause: c }).match(/cause=(\S+)$/)?.[1];
  expect(cause(new TypeError('x'))).toBe('TypeError');
  expect(['SECRET string', null, { name: 'a b' }, { name: '비밀' }, { name: 'A'.repeat(41) }, { name: 42 }].map(cause)).toEqual(['-', '-', '-', '-', '-', '-']);
});

test('REQ-644 · dev=false면 console 0회이고 응답 헤더를 읽지도 않는다 · dev=true면 console.log 1회 · 인자는 줄 하나', () => {
  const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    const trap = {
      status: 500,
      headers: {
        get: () => {
          throw new Error('운영에서 헤더를 읽었다');
        },
      } as unknown as Headers,
    };
    expect(() => logFail({ kind: 'http', method: 'GET', path: '/api/books', response: trap }, false)).not.toThrow();
    expect(spy).not.toHaveBeenCalled();

    const f: Fail = { kind: 'network', method: 'GET', path: '/api/x', cause: new Error('x') };
    logFail(f, true);
    expect(spy.mock.calls).toEqual([[failLine(f)]]);
    expect(spy.mock.calls[0][0]).toBe('[api] fail kind=network GET /api/x status=- rid=- cause=Error');
  } finally {
    spy.mockRestore();
  }
});
