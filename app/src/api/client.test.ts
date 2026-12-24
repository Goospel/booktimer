// API 클라이언트 계약(v1 REQ-30 — 미니앱 api.ts 이식). 토큰은 SecureStore(Keychain)에 둔다.
jest.mock('expo-application', () => ({ applicationId: 'com.goospel.chaeksaenggeul' })); // 출시 바이너리 — 아래 https://booktimer.app 단언이 REQ-03 회귀 가드
const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItemAsync: jest.fn(async (k: string, v: string) => void mockStore.set(k, v)),
  deleteItemAsync: jest.fn(async (k: string) => void mockStore.delete(k)),
}));

import { account, ApiError, appleSignIn, blog, failText, idTokenSignIn, library, margins, NetworkError, reading, request, session, study, studyNotes, UnauthorizedError, writing } from './client';

const fetchMock = jest.fn();
global.fetch = fetchMock as unknown as typeof fetch;
// jest의 __DEV__는 true — 실패 갈래가 찍는 [api] fail 줄(로그·관측성 1차 PR-F)을 여기서 받는다
const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);

function reply(status: number, body: string, rid?: string) {
  return { ok: status >= 200 && status < 300, status, headers: new Headers(rid === undefined ? {} : { 'X-Request-Id': rid }), text: async () => body } as Response;
}

beforeEach(() => {
  mockStore.clear();
  fetchMock.mockReset();
  logSpy.mockClear();
});

describe('REQ-30 · request', () => {
  test('REQ-30 · 401이면 토큰을 지우고 UnauthorizedError', async () => {
    await session.save({ token: 'tok', userId: 17, webAccount: true });
    fetchMock.mockResolvedValueOnce(reply(401, ''));
    await expect(request('/api/dashboard')).rejects.toBeInstanceOf(UnauthorizedError);
    expect(mockStore.size).toBe(0);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer tok');
  });

  test('REQ-30 · fetch 실패는 NetworkError', async () => {
    await session.save({ token: 'tok', userId: 17, webAccount: false });
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(request('/api/dashboard')).rejects.toBeInstanceOf(NetworkError);
    expect(mockStore.get('booktimer.token')).toBe('tok'); // 연결 실패는 로그아웃이 아니다
  });

  test('REQ-30 · 서버 문구를 그대로 쓴다', async () => {
    const msg = '코드가 맞지 않거나 시간이 지났어요 — 웹 설정에서 새 코드를 받아 주세요';
    fetchMock.mockResolvedValueOnce(reply(400, msg));
    const err = await request<never>('/api/x', { body: {} }).catch((e: ApiError) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe(msg);
    expect(err.status).toBe(400);
    // HTML 오류 페이지(전역 핸들러)는 문구로 쓰지 않는다
    fetchMock.mockResolvedValueOnce(reply(500, '<!DOCTYPE html><html>…'));
    const html = await request<never>('/api/x').catch((e: ApiError) => e);
    expect(html.message).toBe('요청에 실패했어요 (500)');
  });

  test('REQ-30 · 로그인 요청(anonymous)의 401은 서버 문구 그대로 ApiError, 세션은 그대로', async () => {
    await session.save({ token: 'tok', userId: 17, webAccount: false });
    fetchMock.mockResolvedValueOnce(reply(401, 'Apple 신원 확인 실패(서버 문구)'));
    const err = await request<never>('/api/app/auth/apple', { body: {}, anonymous: true }).catch((e: ApiError) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe('Apple 신원 확인 실패(서버 문구)');
    expect(err.status).toBe(401);
    expect(mockStore.get('booktimer.token')).toBe('tok');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });
});

describe('Apple 로그인 흐름(v1 §4.3 — LOGIN 먼저, 없으면 같은 토큰으로 REGISTER/LINK)', () => {
  const body = (i: number) => JSON.parse(fetchMock.mock.calls[i][1].body);

  test('시작 모드: 모르는 신원이면 REGISTER(ageConfirmed) 뒤 세션을 저장한다', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, JSON.stringify({ registered: false, token: null, created: false, webAccount: false, userId: null })))
      .mockResolvedValueOnce(reply(200, JSON.stringify({ registered: true, token: 'new', created: true, webAccount: false, userId: 99 })));
    const r = await appleSignIn({ mode: 'start', identityToken: 'jwt', code: '' });
    expect(body(0)).toEqual({ identityToken: 'jwt', intent: 'LOGIN' });
    expect(body(1)).toEqual({ identityToken: 'jwt', intent: 'REGISTER', ageConfirmed: true });
    expect(r.notice).toBeUndefined();
    expect(await session.token()).toBe('new');
    expect(mockStore.get('booktimer.userId')).toBe('99');
  });

  test('웹 계정 모드: 모르는 신원이면 LINK(코드), 이미 앱 계정이 있으면 그 계정으로 들어오고 안내한다', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200, JSON.stringify({ registered: false, token: null, created: false, webAccount: false, userId: null })))
      .mockResolvedValueOnce(reply(200, JSON.stringify({ registered: true, token: 'linked', created: false, webAccount: true, userId: 17 })));
    await appleSignIn({ mode: 'link', identityToken: 'jwt', code: ' ABCD1234 ' });
    expect(body(1)).toEqual({ identityToken: 'jwt', intent: 'LINK', linkCode: 'ABCD1234' });
    expect(mockStore.get('booktimer.webAccount')).toBe('true');

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(reply(200, JSON.stringify({ registered: true, token: 'app', created: false, webAccount: false, userId: 5 })));
    const r = await appleSignIn({ mode: 'link', identityToken: 'jwt', code: 'ABCD1234' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r.notice).toContain('그 계정으로 들어왔어요');
    expect(await session.token()).toBe('app');
  });
});

describe('구글 · 카카오 로그인 흐름(PR-P ③ — LOGIN 먼저, 없으면 같은 토큰으로 REGISTER · LINK 없음)', () => {
  const body = (i: number) => JSON.parse(fetchMock.mock.calls[i][1].body);
  const url = (i: number) => fetchMock.mock.calls[i][0];
  const unknown = (extra: object = {}) =>
    reply(200, JSON.stringify({ registered: false, token: null, created: false, webAccount: false, userId: null, authProvider: null, appleLinked: false, googleLinked: false, unverifiedWebAccount: false, ...extra }));
  const joined = (extra: object = {}) =>
    reply(200, JSON.stringify({ registered: true, token: 'new', created: true, webAccount: false, userId: 99, authProvider: 'KAKAO', appleLinked: false, googleLinked: false, unverifiedWebAccount: false, ...extra }));
  const never = async () => { throw new Error('확인 창이 뜨면 안 된다'); };

  test('REQ-86 · 구글 · 카카오도 LOGIN 먼저, 모르는 신원이면 같은 토큰으로 REGISTER(ageConfirmed) 뒤 세션을 저장한다 — 문은 /api/app/auth/{google|kakao}, LINK는 보내지 않는다', async () => {
    for (const provider of ['google', 'kakao'] as const) {
      for (const ageConfirmed of [true, false]) {
        mockStore.clear();
        fetchMock.mockReset();
        fetchMock.mockResolvedValueOnce(unknown()).mockResolvedValueOnce(joined());
        expect(await idTokenSignIn({ provider, identityToken: 'jwt', ageConfirmed, confirmUnverified: never })).toEqual({});
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect([url(0), url(1)]).toEqual([`https://booktimer.app/api/app/auth/${provider}`, `https://booktimer.app/api/app/auth/${provider}`]);
        expect(body(0)).toEqual({ identityToken: 'jwt', intent: 'LOGIN' });
        expect(body(1)).toEqual({ identityToken: 'jwt', intent: 'REGISTER', ageConfirmed }); // 화면 값 그대로 — 하드코딩 참이 아니다
        expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
        expect(await session.token()).toBe('new');
        expect(mockStore.get('booktimer.userId')).toBe('99');
      }
    }
    // 이미 있는 신원이면 LOGIN 한 번으로 끝난다
    mockStore.clear();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(joined({ token: 'old', userId: 5 }));
    await idTokenSignIn({ provider: 'google', identityToken: 'jwt', ageConfirmed: true, confirmUnverified: never });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await session.token()).toBe('old');
  });

  test('REQ-156 · 구글 · 카카오 로그인도 원 가입 경로 · Apple 연결 · 구글 고정 여부를 기기에 남긴다', async () => {
    fetchMock.mockResolvedValueOnce(joined({ webAccount: true, userId: 17, authProvider: 'GOOGLE', appleLinked: true, googleLinked: true }));
    await idTokenSignIn({ provider: 'google', identityToken: 'jwt', ageConfirmed: true, confirmUnverified: never });
    expect(await session.account()).toEqual({ authProvider: 'GOOGLE', appleLinked: true, googleLinked: true, webAccount: true });

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(unknown()).mockResolvedValueOnce(joined());
    await idTokenSignIn({ provider: 'kakao', identityToken: 'jwt', ageConfirmed: true, confirmUnverified: never });
    expect(await session.account()).toEqual({ authProvider: 'KAKAO', appleLinked: false, googleLinked: false, webAccount: false });
  });

  test('REQ-79 · (앱) 구글 LOGIN이 인증 안 된 웹 계정을 알리면 확인을 받은 뒤에만 REGISTER한다 — 거절이면 REGISTER 0 · 세션 0', async () => {
    let asked = 0;
    fetchMock.mockResolvedValueOnce(unknown({ unverifiedWebAccount: true }));
    const no = await idTokenSignIn({ provider: 'google', identityToken: 'jwt', ageConfirmed: true, confirmUnverified: async () => (asked++, false) });
    expect(no).toEqual({ cancelled: true });
    expect(asked).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockStore.size).toBe(0);

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(unknown({ unverifiedWebAccount: true })).mockResolvedValueOnce(joined({ authProvider: 'GOOGLE' }));
    const yes = await idTokenSignIn({ provider: 'google', identityToken: 'jwt', ageConfirmed: true, confirmUnverified: async () => (asked++, true) });
    expect(yes).toEqual({});
    expect(asked).toBe(2);
    expect(body(1)).toEqual({ identityToken: 'jwt', intent: 'REGISTER', ageConfirmed: true });
    expect(await session.token()).toBe('new');
  });

  test('REQ-79 · (앱) 다른 구글 계정에 고정된 이메일(409)이면 서버 문구 그대로 던지고 세션은 그대로다', async () => {
    await session.save({ token: 'tok', userId: 3, webAccount: false });
    const msg = '이 이메일은 다른 구글 계정과 이어져 있어요';
    fetchMock.mockResolvedValueOnce(reply(409, msg));
    const err = await idTokenSignIn({ provider: 'google', identityToken: 'jwt', ageConfirmed: true, confirmUnverified: never }).catch((e: ApiError) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toBe(msg);
    expect((err as ApiError).status).toBe(409);
    expect(mockStore.get('booktimer.token')).toBe('tok');
    expect(mockStore.get('booktimer.userId')).toBe('3');
  });
});

test('REQ-125 · 검색어는 encodeURIComponent로 싣는다', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, JSON.stringify({ results: [] })));
  await library.search('데미안 & 헤세');
  expect(fetchMock.mock.calls[0][0]).toBe('https://booktimer.app/api/books/search?q=%EB%8D%B0%EB%AF%B8%EC%95%88%20%26%20%ED%97%A4%EC%84%B8');
});

test('REQ-40 · 쪽지 만들기 본문은 bookId · quote · text뿐이다(shared · bgCode 없음)', async () => {
  fetchMock.mockResolvedValueOnce(reply(200, '{}'));
  await margins.add({ bookId: 7, quote: null, text: '좋다' });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ bookId: 7, quote: null, text: '좋다' });
});

test('M1 · 쪽지 API 경로 · 메서드는 서버 AppMarginApiController와 같다', async () => {
  fetchMock.mockResolvedValue(reply(200, '{}'));
  await margins.ofBook(3);
  await margins.bookless();
  await margins.get(70);
  await margins.add({ bookId: null, quote: null, text: '책 없는 쪽지' });
  await margins.edit(70, { quote: null, text: '고친 쪽지', revision: 0, exported: true });
  await margins.delete(70);
  await margins.ai(70, { step: 'ASK', revision: 1, focus: null });
  const sent = fetchMock.mock.calls.map(([url, init]) => [url.replace('https://booktimer.app', ''), init.method, init.body && JSON.parse(init.body)]);
  expect(sent).toEqual([
    ['/api/app/books/3/margins', 'GET', undefined],
    ['/api/app/margins?book=none', 'GET', undefined],
    ['/api/app/margins/70', 'GET', undefined],
    ['/api/app/margins', 'POST', { bookId: null, quote: null, text: '책 없는 쪽지' }],
    ['/api/app/margins/70', 'PUT', { quote: null, text: '고친 쪽지', revision: 0, exported: true }],
    ['/api/app/margins/70', 'DELETE', undefined],
    ['/api/app/margins/70/ai', 'POST', { step: 'ASK', revision: 1, focus: null }],
  ]);
});

test('필기 REQ-06 · 필기 API 경로 · 메서드 · 몸은 서버 StudyNoteApiController와 같다', async () => {
  fetchMock.mockResolvedValue(reply(200, '{}'));
  await studyNotes.list(3);
  await studyNotes.get(70);
  await studyNotes.create({ bookId: 3, title: '', body: '첫 필기' });
  await studyNotes.update(70, { title: '제목', body: '고친 필기', revision: 2, imageAware: true });
  await studyNotes.remove(70, 4);
  const sent = fetchMock.mock.calls.map(([url, init]) => [url.replace('https://booktimer.app', ''), init.method, init.body && JSON.parse(init.body)]);
  expect(sent).toEqual([
    ['/api/study/notes?bookId=3', 'GET', undefined],
    ['/api/study/notes/70', 'GET', undefined],
    ['/api/study/notes', 'POST', { bookId: 3, title: '', body: '첫 필기' }],
    ['/api/study/notes/70', 'POST', { title: '제목', body: '고친 필기', revision: 2, imageAware: true }],
    ['/api/study/notes/70/delete', 'POST', { revision: 4 }],
  ]);
});

test('REQ-273 · 홈 블로그 목록은 GET /api/app/blog/posts?limit=3(서버 AppBlogApiController.list)', async () => {
  fetchMock.mockResolvedValue(reply(200, '{"posts":[],"next":null}'));
  await expect(blog.posts(3)).resolves.toEqual({ posts: [], next: null });
  const sent = fetchMock.mock.calls.map(([url, init]) => [url.replace('https://booktimer.app', ''), init.method, init.body]);
  expect(sent).toEqual([['/api/app/blog/posts?limit=3', 'GET', undefined]]);
});

test('D2 더미 블로그 · 스위치를 켜면 서버에 묻지 않고 가짜 글을 돌려주고, 끄면 다시 서버를 읽는다', async () => {
  process.env.EXPO_PUBLIC_DUMMY_BLOG = '1';
  try {
    const page = await blog.posts(3);
    expect(page.posts).toHaveLength(3);
    expect(page.posts.every((p) => p.authorName.includes('더미'))).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    delete process.env.EXPO_PUBLIC_DUMMY_BLOG;
  }
  fetchMock.mockResolvedValue(reply(200, '{"posts":[],"next":null}'));
  await expect(blog.posts(3)).resolves.toEqual({ posts: [], next: null });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

// client가 판정에 __DEV__를 그대로 넘기는지(true로 굳히면 출시에서 막을 것이 「빌드 때 변수 없음」 하나만 남는다 — 리뷰 Minor)
test('D2 더미 블로그 · 출시 번들(__DEV__ false)은 스위치가 켜져 있어도 서버를 읽는다', async () => {
  const g = globalThis as { __DEV__?: boolean };
  const dev = g.__DEV__;
  process.env.EXPO_PUBLIC_DUMMY_BLOG = '1';
  g.__DEV__ = false;
  try {
    fetchMock.mockResolvedValue(reply(200, '{"posts":[],"next":null}'));
    await expect(blog.posts(3)).resolves.toEqual({ posts: [], next: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally {
    g.__DEV__ = dev;
    delete process.env.EXPO_PUBLIC_DUMMY_BLOG;
  }
});

test('실패 문구 · 서버 평문과 연결 문구는 그대로, 문구 없는 실패(HTML 오류 페이지)는 화면 문구로 바꾼다', () => {
  const fb = '상태를 바꾸지 못했어요 — 잠시 뒤 다시 해 주세요';
  expect(failText(new ApiError(404, '책을 찾을 수 없어요'), fb)).toBe('책을 찾을 수 없어요');
  expect(failText(new NetworkError(), fb)).toBe(new NetworkError().message);
  expect(failText(new ApiError(400, '요청에 실패했어요 (400)'), fb)).toBe(fb);
  expect(failText(new Error('boom'), fb)).toBe(fb);
});

// 타이머 오프라인 T2 — 공부 시작은 서버에 보내지 않는다(기기 원장 · 금지 표 REQ-377). 정지는 웹에서 시작한 측정에 남는다(REQ-376)
test('REQ-98 · 공부 정지는 {}를 싣는다', async () => {
  fetchMock.mockResolvedValue(reply(200, '{}'));
  await study.stop();
  expect(fetchMock.mock.calls[0][0]).toBe('https://booktimer.app/api/study/stop');
  expect(fetchMock.mock.calls[0][1].method).toBe('POST');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({});
});

test('REQ-99 · 공부 서재 빼기는 POST /api/study/books/{id}/delete다', async () => {
  fetchMock.mockResolvedValue(reply(200, '{"deleted":true}'));
  await study.remove(12);
  expect(fetchMock.mock.calls[0][0]).toBe('https://booktimer.app/api/study/books/12/delete');
  expect(fetchMock.mock.calls[0][1].method).toBe('POST');
});

// ── 설정 · 로그아웃 · 계정 삭제(PR-I) ─────────────────────────────────────────
test('REQ-156 · 로그인하면 원 가입 경로·Apple 연결·구글 고정 여부를 기기에 남기고 세션을 지우면 함께 지운다', async () => {
  fetchMock.mockResolvedValueOnce(
    reply(200, JSON.stringify({ registered: true, token: 't', created: false, webAccount: true, userId: 17, authProvider: 'GOOGLE', appleLinked: true, googleLinked: true, unverifiedWebAccount: false })),
  );
  await appleSignIn({ mode: 'start', identityToken: 'jwt', code: '' });
  expect(await session.account()).toEqual({ authProvider: 'GOOGLE', appleLinked: true, googleLinked: true, webAccount: true });

  await session.clear();
  expect(await session.account()).toEqual({ authProvider: null, appleLinked: false, googleLinked: false, webAccount: false });
  expect(mockStore.size).toBe(0);

  // PR-I 전에 로그인한 옛 세션 — 셋 없이 저장돼 있다
  await session.save({ token: 'old', userId: 3, webAccount: false });
  expect(await session.account()).toEqual({ authProvider: null, appleLinked: false, googleLinked: false, webAccount: false });
});

test('REQ-154 · 동의 상태는 GET /api/app/ai-consent로 읽고, 거두기는 PUT agree:false다', async () => {
  fetchMock.mockResolvedValue(reply(200, JSON.stringify({ aiConsent: false, aiConsentAt: null })));
  await account.consent();
  await writing.consent(false);
  expect(fetchMock.mock.calls[0][0]).toBe('https://booktimer.app/api/app/ai-consent');
  expect(fetchMock.mock.calls[0][1].method).toBe('GET');
  expect(fetchMock.mock.calls[0][1].body).toBeUndefined();
  expect(fetchMock.mock.calls[1][0]).toBe('https://booktimer.app/api/app/ai-consent');
  expect(fetchMock.mock.calls[1][1].method).toBe('PUT');
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ agree: false });
});

test('REQ-155 · 로그아웃은 POST /api/app/logout이다', async () => {
  await session.save({ token: 'tok', userId: 17, webAccount: false });
  fetchMock.mockResolvedValueOnce(reply(204, ''));
  await account.logout();
  expect(fetchMock.mock.calls[0][0]).toBe('https://booktimer.app/api/app/logout');
  expect(fetchMock.mock.calls[0][1].method).toBe('POST');
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer tok');
});

test('REQ-157 · 탈퇴는 provider APPLE과 방금 받은 identityToken·authorizationCode를 싣는다', async () => {
  fetchMock.mockResolvedValueOnce(reply(204, ''));
  await account.remove({ provider: 'APPLE', identityToken: 'jwt', authorizationCode: 'code' });
  expect(fetchMock.mock.calls[0][0]).toBe('https://booktimer.app/api/app/account/delete');
  expect(fetchMock.mock.calls[0][1].method).toBe('POST');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ provider: 'APPLE', identityToken: 'jwt', authorizationCode: 'code' });
});

// 타이머 오프라인 T0 — 매달린 연결(신호는 있는데 응답이 없다)에서 단추가 끝없이 돌지 않게(REQ-356 · 설계 §7.2).
describe('REQ-356 · 요청 상한', () => {
  // signal이 abort될 때만 끝나는 fetch — 응답이 영영 오지 않는 연결
  const hang = () =>
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) => new Promise((_ok, fail) => init.signal?.addEventListener('abort', () => fail(new Error('aborted')))),
    );
  /** ms − 1엔 아직 미결, ms에 NetworkError */
  async function cutAt(call: () => Promise<unknown>, ms: number) {
    let out: unknown = 'pending';
    void call().then(
      () => (out = 'ok'),
      (e) => (out = e),
    );
    await jest.advanceTimersByTimeAsync(ms - 1);
    expect(out).toBe('pending');
    await jest.advanceTimersByTimeAsync(1);
    expect(out).toBeInstanceOf(NetworkError);
  }
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('REQ-356 · timeoutMs가 지나도록 응답이 없으면 NetworkError', async () => {
    hang();
    await cutAt(() => request('/api/x', { timeoutMs: 10_000 }), 10_000);
  });

  test('REQ-356 · 머리는 왔는데 본문이 매달려도 상한에 끊는다(본문까지 상한 안 — 설계 §7.2)', async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => ({
      status: 200,
      ok: true,
      text: () => new Promise((_ok, fail) => init.signal?.addEventListener('abort', () => fail(new Error('aborted')))),
    }));
    await cutAt(() => request('/api/x', { timeoutMs: 10_000 }), 10_000);
  });

  test('REQ-356 · 성공하면 타이머가 남지 않는다', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, '{}'));
    await request('/api/x', { timeoutMs: 10_000 });
    expect(jest.getTimerCount()).toBe(0);
  });

  test('REQ-356 · timeoutMs가 없는 요청은 상한이 없다', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, ''));
    await request('/api/x');
    expect(fetchMock.mock.calls[0][1].signal).toBeUndefined();
  });

  // T2에서 서버 시작 문이 없어져(REQ-377) 「시작에는 상한을 싣지 않는다」 단언은 뺐다 — 정지 · 대시보드 상한 단언은 그대로
  test('REQ-356 · 정지는 10초 · 대시보드는 30초 상한을 싣는다', async () => {
    hang();
    await cutAt(() => reading.stop(), 10_000);
    await cutAt(() => study.stop(), 10_000);
    await cutAt(reading.dashboard, 30_000); // 함수로 넘긴다 — 직접 호출은 금지 표 REQ-348이 막는다
  });

  // 타이머 오프라인 T2 — 기기에서 끝난 측정을 기기 시각 그대로 마감 문으로 올린다(설계 §6.2 · §6.5)
  test('REQ-359 · 마감 요청은 모드별 문에 {startedAt, endedAt, bookId}를 10초 상한으로 싣는다', async () => {
    const b = { startedAt: '2026-11-03T01:00:00.000Z', endedAt: '2026-11-03T01:10:00.000Z', bookId: 3 };
    fetchMock.mockResolvedValueOnce(reply(200, '{"trimmedSeconds":120}')).mockResolvedValueOnce(reply(200, '{"trimmedSeconds":0}'));
    expect(await reading.finish(b)).toEqual({ trimmedSeconds: 120 });
    expect(await study.finish({ ...b, bookId: null })).toEqual({ trimmedSeconds: 0 });
    expect(fetchMock.mock.calls.map((c) => [c[0], c[1].method, JSON.parse(c[1].body)])).toEqual([
      ['https://booktimer.app/api/sessions/finish', 'POST', b],
      ['https://booktimer.app/api/study/finish', 'POST', { ...b, bookId: null }],
    ]);
    hang();
    await cutAt(() => reading.finish(b), 10_000);
    await cutAt(() => study.finish(b), 10_000);
  });

  // 여백 오프라인 열기 — 쪽지 한 장 읽기만 상한(설계 §6 · P3)
  test('REQ-392 · 쪽지 한 장 읽기는 10초 상한을 싣는다(지하철 응답 없음에서 기기 칸으로 연다)', async () => {
    hang();
    await cutAt(() => margins.get(7), 10_000);
  });

  // 음성 판정 전용 — 양성은 위 줄(같은 하니스가 상한을 잡는다)
  test('REQ-392 · 쪽지 만들기 · 저장에는 상한이 없다(비멱등 · 판 대조)', async () => {
    fetchMock.mockResolvedValue(reply(200, '{}'));
    await margins.add({ bookId: 1, quote: null, text: 'a' });
    await margins.edit(7, { quote: null, text: 'a', revision: 0 });
    expect(fetchMock.mock.calls.map((c) => c[1].signal)).toEqual([undefined, undefined]);
  });

  test('REQ-645 · 상한에 끊기면 timeout 한 줄 — 머리 전 · 본문 중 둘 다(응답을 안 읽어 status · rid는 -)', async () => {
    hang();
    await cutAt(() => margins.get(7), 10_000);
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => ({
      status: 200,
      ok: true,
      text: () => new Promise((_ok, fail) => init.signal?.addEventListener('abort', () => fail(new Error('aborted')))),
    }));
    await cutAt(() => request('/api/x', { timeoutMs: 10_000 }), 10_000);
    expect(logSpy.mock.calls).toEqual([
      ['[api] fail kind=timeout GET /api/app/margins/{id} status=- rid=- cause=Error'],
      ['[api] fail kind=timeout GET /api/x status=- rid=- cause=Error'],
    ]);
  });
});

// 로그·관측성 1차 PR-F — request()의 실패 갈래마다 Metro에 고정 꼴 한 줄(줄 꼴 자체는 failLog.test)
describe('REQ-645 · 실패 한 줄(로그·관측성 PR-F)', () => {
  const RID = '0123456789abcdef';

  test('REQ-645 · 연결 실패는 network 한 줄 — 상한이 걸린 요청도 abort 전이면 network · 토큰 · 쿼리 값은 없다', async () => {
    await session.save({ token: 'tok-SECRET', userId: 17, webAccount: false });
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(request('/api/books/search?q=%EB%B9%84%EB%B0%80')).rejects.toBeInstanceOf(NetworkError);
    await expect(margins.get(7)).rejects.toBeInstanceOf(NetworkError); // 실시계 — 10초 타이머는 finally가 지운다
    expect(logSpy.mock.calls).toEqual([
      ['[api] fail kind=network GET /api/books/search status=- rid=- cause=TypeError'],
      ['[api] fail kind=network GET /api/app/margins/{id} status=- rid=- cause=TypeError'],
    ]);
  });

  test('REQ-645 · 로그인 아닌 401은 auth · 로그인 요청 401과 409는 http — 요청 ID는 싣고 서버 문구는 싣지 않는다', async () => {
    await session.save({ token: 'tok', userId: 17, webAccount: false });
    fetchMock
      .mockResolvedValueOnce(reply(409, '낡은 판이에요 SECRET-BODY', RID))
      .mockResolvedValueOnce(reply(401, 'Apple 신원 확인 실패(서버 문구)'))
      .mockResolvedValueOnce(reply(401, '', RID));
    await expect(margins.edit(7, { quote: null, text: 'a', revision: 0 })).rejects.toBeInstanceOf(ApiError);
    await expect(request('/api/app/auth/apple', { body: {}, anonymous: true })).rejects.toBeInstanceOf(ApiError);
    await expect(library.shelf()).rejects.toBeInstanceOf(UnauthorizedError);
    expect(logSpy.mock.calls).toEqual([
      [`[api] fail kind=http PUT /api/app/margins/{id} status=409 rid=${RID} cause=-`],
      ['[api] fail kind=http POST /api/app/auth/apple status=401 rid=- cause=-'],
      [`[api] fail kind=auth GET /api/books status=401 rid=${RID} cause=-`],
    ]);
  });

  test('REQ-645 · 성공 본문 JSON이 깨지면 parse 한 줄 · 같은 SyntaxError를 그대로 던진다', async () => {
    const html = '<!DOCTYPE html><html>로그인</html>';
    let parseErr: unknown;
    try {
      JSON.parse(html);
    } catch (e) {
      parseErr = e;
    }
    fetchMock.mockResolvedValueOnce(reply(200, html, RID));
    const err = await library.shelf().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SyntaxError);
    expect((err as Error).message).toBe((parseErr as Error).message); // 새 SyntaxError로 바꿔 던지면 빨갛다(리뷰 M9)
    expect(logSpy.mock.calls).toEqual([[`[api] fail kind=parse GET /api/books status=200 rid=${RID} cause=SyntaxError`]]);
  });

  test('REQ-645 · 401 줄은 세션 지우기 앞 — 지우기가 던져도 auth 줄은 남는다', async () => {
    await session.save({ token: 'tok', userId: 17, webAccount: false });
    const store = jest.requireMock('expo-secure-store') as { deleteItemAsync: jest.Mock };
    store.deleteItemAsync.mockRejectedValueOnce(new Error('keychain'));
    fetchMock.mockResolvedValueOnce(reply(401, '', RID));
    await expect(library.shelf()).rejects.toThrow('keychain');
    expect(logSpy.mock.calls).toEqual([[`[api] fail kind=auth GET /api/books status=401 rid=${RID} cause=-`]]);
  });

  // 회귀 가드 — 양성 대조는 위 network · http · parse 시험
  test('REQ-645 · 성공(빈 본문 포함)은 0줄', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, '{}', RID)).mockResolvedValueOnce(reply(204, ''));
    await library.shelf();
    await request('/api/x', { method: 'DELETE' });
    expect(logSpy).not.toHaveBeenCalled();
  });

  // client가 판정에 __DEV__를 그대로 넘기는지(true로 굳히지 않았는지) — 짝은 위 network 시험
  test('REQ-644 · 출시 번들(__DEV__ false)은 실패해도 0줄 · 던지는 오류는 그대로', async () => {
    const g = globalThis as { __DEV__?: boolean };
    const dev = g.__DEV__;
    g.__DEV__ = false;
    try {
      fetchMock.mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce(reply(500, '', RID));
      await expect(request('/api/x')).rejects.toBeInstanceOf(NetworkError);
      await expect(request('/api/x')).rejects.toBeInstanceOf(ApiError);
      expect(logSpy).not.toHaveBeenCalled();
    } finally {
      g.__DEV__ = dev;
    }
  });

  test('REQ-646 · 연결 실패의 원 예외는 NetworkError.cause에 남고 메시지 · failText는 그대로', async () => {
    const orig = new TypeError('Network request failed');
    fetchMock.mockRejectedValueOnce(orig);
    const e = await request<never>('/api/x').catch((x: NetworkError) => x);
    expect(e).toBeInstanceOf(NetworkError);
    expect(e.cause).toBe(orig);
    expect(e.message).toBe(new NetworkError().message);
    expect(failText(e, 'fb')).toBe(new NetworkError().message);
  });
});
