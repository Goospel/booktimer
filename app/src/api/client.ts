// 서버 API 클라이언트 — 미니앱 api.ts 계약 이식(v1 REQ-30). 토큰·userId·webAccount는 SecureStore(Keychain).
// 주소는 설정에 두지 않는다(지문) — 바이너리로 고른다(baseUrl.ts): 출시 = 운영 · 개발 = PC 시험 서버(시험 환경 설계 2026-12-14).
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

import { apiBaseFor, logBase } from './baseUrl';
import { DUMMY_POSTS, dummyBlogOn } from './devFixtures';
import { logFail } from './failLog';
import type {
  AddRequest,
  AppAuthResponse,
  AiView,
  AppleIntent,
  BlogPage,
  ConsentView,
  CreateMargin,
  Dashboard,
  DeleteRequest,
  EditMargin,
  FinishBody,
  FinishResult,
  MarginSummary,
  MarginView,
  MaterialsView,
  MyBookSummary,
  SearchResponse,
  ShelfResponse,
  ShelfStatus,
  Step,
  StudyAddRequest,
  StudyBook,
  StudyNoteList,
  StudyNoteView,
  StudyShelfResponse,
} from './types';

// process.env.EXPO_PUBLIC_API_BASE_URL은 이 꼴 그대로 적는다 — Babel이 이 식만 값으로 바꿔 넣는다(구조 분해 · 동적 접근은 안 바뀐다)
const BASE_URL = apiBaseFor(Application.applicationId, process.env.EXPO_PUBLIC_API_BASE_URL, Constants.expoConfig?.hostUri);
logBase(Application.applicationId, BASE_URL);
export const NO_SERVER = '개발 앱이 시험 서버 주소를 못 찾았어요 — PC에서 Metro로 열어 주세요';

const KEY = {
  token: 'booktimer.token',
  userId: 'booktimer.userId',
  webAccount: 'booktimer.webAccount',
  authProvider: 'booktimer.authProvider',
  appleLinked: 'booktimer.appleLinked',
  googleLinked: 'booktimer.googleLinked',
} as const;

/** 마지막 로그인 응답의 로그인 정보 — 탈퇴 갈래(lib/deleteVia). PR-I 전에 로그인한 세션은 authProvider가 null이다. */
export interface AccountInfo {
  authProvider: string | null;
  appleLinked: boolean;
  googleLinked: boolean;
  webAccount: boolean;
}

// ── 세션 — 로그인 상태가 바뀌면(로그인 · 401) 화면 틀이 다시 그린다 ───────────
const listeners = new Set<(signedIn: boolean) => void>();
export const session = {
  token: () => SecureStore.getItemAsync(KEY.token),
  /** 기기 초안 칸의 주인(v1 REQ-38) — 로그인할 때 저장한 값 */
  async userId(): Promise<number | null> {
    const v = await SecureStore.getItemAsync(KEY.userId);
    return v === null ? null : Number(v);
  },
  async account(): Promise<AccountInfo> {
    const [authProvider, appleLinked, googleLinked, webAccount] = await Promise.all(
      [KEY.authProvider, KEY.appleLinked, KEY.googleLinked, KEY.webAccount].map((k) => SecureStore.getItemAsync(k)),
    );
    return { authProvider, appleLinked: appleLinked === 'true', googleLinked: googleLinked === 'true', webAccount: webAccount === 'true' };
  },
  async save(p: { token: string; userId: number; webAccount: boolean; authProvider?: string | null; appleLinked?: boolean; googleLinked?: boolean }) {
    await SecureStore.setItemAsync(KEY.userId, String(p.userId));
    await SecureStore.setItemAsync(KEY.webAccount, String(p.webAccount));
    if (p.authProvider) await SecureStore.setItemAsync(KEY.authProvider, p.authProvider);
    else await SecureStore.deleteItemAsync(KEY.authProvider);
    await SecureStore.setItemAsync(KEY.appleLinked, String(!!p.appleLinked));
    await SecureStore.setItemAsync(KEY.googleLinked, String(!!p.googleLinked));
    await SecureStore.setItemAsync(KEY.token, p.token);
    listeners.forEach((l) => l(true));
  },
  async clear() {
    await Promise.all(Object.values(KEY).map((k) => SecureStore.deleteItemAsync(k)));
    listeners.forEach((l) => l(false));
  },
  subscribe(l: (signedIn: boolean) => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

/** 토큰이 없거나 만료됨 — 화면 틀이 로그인 화면으로 돌아간다. */
export class UnauthorizedError extends Error {
  constructor() {
    super('다시 로그인해 주세요');
    this.name = 'UnauthorizedError';
  }
}

/** 그 밖의 실패 — 서버가 준 문구를 그대로 띄운다(연결 코드 오류 · 409 등). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 요청이 서버에 닿지도 못함 — fetch가 던지는 영문 TypeError를 화면에 내지 않는다. 원 예외는 cause에(화면 · 실패 줄엔 안 낸다) */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super('인터넷에 연결되지 않았어요 — 연결한 뒤 다시 해 주세요');
    this.name = 'NetworkError';
    this.cause = cause;
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  /** 토큰을 싣지 않고 401도 세션을 지우지 않는다(로그인 요청). */
  anonymous?: boolean;
  /** 이 안에 응답(본문까지)이 없으면 끊고 NetworkError(REQ-356) — 신호는 있는데 응답이 없는 연결(지하철). 없으면 상한 없음 */
  timeoutMs?: number;
}

/** 요청 상한(REQ-356 — 조절 상수). 정지는 실패해도 늘 다시 읽으므로 늦게 닿은 정지가 화면을 속이지 않는다. 마감은 겹침 빼기로 멱등이라 다시 보내도 한 번이다 */
export const MEASURE_TIMEOUT_MS = 10_000;
export const DASHBOARD_TIMEOUT_MS = 30_000;
/** 쪽지 한 장 읽기 — 멱등 GET · 지하철 응답 없음에서 10초 뒤 기기 칸으로 연다(REQ-392). 만들기 · 저장에는 걸지 않는다(비멱등 · 판 대조) */
export const NOTE_TIMEOUT_MS = 10_000;

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (BASE_URL === null) throw new ApiError(0, NO_SERVER); // 토큰을 읽기 전 — 어디에도 보내지 않는다
  const { body, anonymous, timeoutMs } = options;
  const method = options.method ?? (body === undefined ? 'GET' : 'POST');
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const saved = anonymous ? null : await session.token();
  if (saved !== null) headers.Authorization = `Bearer ${saved}`;

  const abort = timeoutMs === undefined ? null : new AbortController();
  const timer = abort && setTimeout(() => abort.abort(), timeoutMs);
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: abort?.signal,
    });
    // 오류 본문은 평문 문구다. 성공 본문은 비어 있을 수 있다. 본문도 상한 안에 받는다(RN fetch는 본문까지 받은 뒤 resolve)
    text = await response.text();
  } catch (e) {
    logFail({ kind: abort?.signal.aborted ? 'timeout' : 'network', method, path, cause: e }); // abort는 위 타이머만 부른다
    throw new NetworkError(e);
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (response.status === 401 && !anonymous) {
    logFail({ kind: 'auth', method, path, response }); // 지우기 앞 — 지우기가 던져도 줄은 남는다
    await session.clear();
    throw new UnauthorizedError();
  }
  if (!response.ok) {
    logFail({ kind: 'http', method, path, response });
    throw new ApiError(response.status, errorMessage(response.status, text));
  }
  if (text === '') return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    logFail({ kind: 'parse', method, path, response, cause: e }); // 예: 토큰 없는 요청이 /login 302 → 200 HTML
    throw e; // 같은 SyntaxError — 화면 동작은 그대로
  }
}

/** 서버 평문 문구가 있으면 그대로. 전역 핸들러의 HTML 오류 페이지면 버리고 상태 코드로 대신한다. */
function errorMessage(status: number, body: string): string {
  const plain = body.trim();
  return plain === '' || plain.startsWith('<') ? `요청에 실패했어요 (${status})` : plain;
}

/** 화면 알림 문구 — 서버 평문 · 연결 문구는 그대로, 문구 없는 실패(위 「요청에 실패했어요 (N)」 · 그 밖 예외)는 화면 문구로. */
export function failText(e: unknown, fallback: string): string {
  if (e instanceof NetworkError) return e.message;
  if (e instanceof ApiError && !/^요청에 실패했어요 \(\d+\)$/.test(e.message)) return e.message;
  return fallback;
}

// ── Apple 로그인(v1 §4.3) — LOGIN 먼저, 없으면 같은 토큰으로 REGISTER(시작) · LINK(웹 계정) ──
const ALREADY_APP_ACCOUNT =
  '이 Apple ID로 만든 Hootnote 계정이 있어서 그 계정으로 들어왔어요 — 웹 계정과 이으려면 설정에서 이 계정을 지운 뒤 다시 연결해 주세요';

type AuthBody = { identityToken: string; intent: AppleIntent; ageConfirmed?: boolean; linkCode?: string };
const auth = (provider: 'apple' | 'google' | 'kakao', body: AuthBody) =>
  request<AppAuthResponse>(`/api/app/auth/${provider}`, { body, anonymous: true });

async function saveSession(res: AppAuthResponse) {
  if (!res.registered || res.token === null || res.userId === null) throw new ApiError(500, '요청에 실패했어요 (500)');
  await session.save({
    token: res.token,
    userId: res.userId,
    webAccount: res.webAccount,
    authProvider: res.authProvider ?? null, // 옛 서버엔 없다
    appleLinked: !!res.appleLinked,
    googleLinked: !!res.googleLinked,
  });
}

export async function appleSignIn(p: { mode: 'start' | 'link'; identityToken: string; code: string }): Promise<{ notice?: string }> {
  let res = await auth('apple', { identityToken: p.identityToken, intent: 'LOGIN' });
  const existed = res.registered;
  if (!existed) {
    res = p.mode === 'start'
      ? await auth('apple', { identityToken: p.identityToken, intent: 'REGISTER', ageConfirmed: true })
      : await auth('apple', { identityToken: p.identityToken, intent: 'LINK', linkCode: p.code.trim() });
  }
  await saveSession(res);
  return existed && p.mode === 'link' ? { notice: ALREADY_APP_ACCOUNT } : {};
}

/**
 * 구글 · 카카오(REQ-86 · 79) — LOGIN 먼저, 없으면 같은 토큰으로 REGISTER. 같은 이메일의 인증 안 된 웹 계정이 있으면(구글) 확인 뒤에만. LINK는 없다.
 * ageConfirmed는 화면 값 그대로 보낸다(호출부 = `mode === 'start' && ageOn`) — 서버가 앱이 보낸 값을 믿는다(AppAuthApiController.java:114 · :147).
 */
export async function idTokenSignIn(p: {
  provider: 'google' | 'kakao';
  identityToken: string;
  ageConfirmed: boolean;
  confirmUnverified: () => Promise<boolean>;
}): Promise<{ cancelled?: true }> {
  let res = await auth(p.provider, { identityToken: p.identityToken, intent: 'LOGIN' });
  if (!res.registered) {
    if (res.unverifiedWebAccount && !(await p.confirmUnverified())) return { cancelled: true }; // 아무것도 저장 · 삭제하지 않는다
    res = await auth(p.provider, { identityToken: p.identityToken, intent: 'REGISTER', ageConfirmed: p.ageConfirmed });
  }
  await saveSession(res);
  return {};
}

// ── 독서 측정 · 하루 목표(PR-F) — 앱은 /api/app/goal 별칭만 부른다(REQ-109) ──────────
// 앱 측정의 시작은 서버에 보내지 않는다(타이머 오프라인 Q1 · 금지 표 REQ-377) — 기기 원장에 적고 끝나면 finish로 올린다. stop은 웹에서 시작한 측정에만(REQ-376)
export const reading = {
  dashboard: () => request<Dashboard>('/api/dashboard', { timeoutMs: DASHBOARD_TIMEOUT_MS }),
  stop: () => request<unknown>('/api/sessions/stop', { method: 'POST', timeoutMs: MEASURE_TIMEOUT_MS }),
  /** 기기에서 끝난 측정을 기기 시각 그대로(타이머 오프라인 T2 — 422만 칸을 지운다, lib/measureSync) */
  finish: (b: FinishBody) => request<FinishResult>('/api/sessions/finish', { body: b, timeoutMs: MEASURE_TIMEOUT_MS }),
  setGoal: (seconds: number) => request<void>('/api/app/goal', { body: { dailyIncrementSeconds: seconds } }),
};

// ── 서재 · 책 담기 · 책 재료(PR-G) — 독서 서재 책만. 공개 범위는 웹이 바꾼다(REQ-40 — 그 문을 부르지 않는다) ──
export const library = {
  shelf: () => request<ShelfResponse>('/api/books'),
  /** 검색어는 인코딩한다(한글 · 공백 · & — REQ-125) */
  search: (q: string) => request<SearchResponse>(`/api/books/search?q=${encodeURIComponent(q)}`),
  /** 바코드 ISBN-13 한 건 조회(ItemLookUp) */
  byIsbn: (isbn: string) => request<SearchResponse>(`/api/books/search?type=isbn&q=${encodeURIComponent(isbn)}`),
  add: (body: AddRequest) => request<MyBookSummary>('/api/books', { body }),
  setStatus: (id: number, status: ShelfStatus) => request<MyBookSummary>(`/api/books/${id}/status`, { body: { status } }),
  materials: (id: number) => request<MaterialsView>(`/api/app/books/${id}/materials`),
};

// ── 여백 쪽지(책생글 M1 — /api/app/margins) — 본문에 공유 · 배경색 필드를 싣지 않는다(REQ-40). 응답은 늘 revision을 준다. 오류는 평문(404 남의·없는 쪽지 · 409 낡은 판) ──
// 앱은 이제 /api/stories를 부르지 않는다(설계 §5.1 — 웹 · 미니앱 경로는 남는다).
export const margins = {
  ofBook: (bookId: number) => request<MarginSummary[]>(`/api/app/books/${bookId}/margins`),
  /** 책 없는 쪽지(C9) */
  bookless: () => request<MarginSummary[]>('/api/app/margins?book=none'),
  get: (id: number) => request<MarginView>(`/api/app/margins/${id}`, { timeoutMs: NOTE_TIMEOUT_MS }),
  /** 첫 저장 때 행을 만든다(J6) — 201 */
  add: (body: CreateMargin) => request<MarginView>('/api/app/margins', { body }),
  edit: (id: number, body: EditMargin) => request<MarginView>(`/api/app/margins/${id}`, { method: 'PUT', body }),
  delete: (id: number) => request<void>(`/api/app/margins/${id}`, { method: 'DELETE' }),
  /** v1 /drafts/{id}/ai와 같은 몸 · 같은 상태 코드 — 응답에 생각 · revision이 없다(REQ-47) */
  ai: (id: number, body: { step: Step; revision: number; focus: string | null }) => request<AiView>(`/api/app/margins/${id}/ai`, { body }),
};

// ── 블로그 읽기(책생글 A2) — 읽기는 허용 목록과 무관(쓰기만 E2 전 허용 목록 — 서버 BlogAccess) ──
export const blog = {
  /** 최신 공개 글(차단 · 가린 글 빠짐 — 서버). 홈은 3편(REQ-273) */
  posts: (limit: number) =>
    dummyBlogOn(__DEV__, process.env.EXPO_PUBLIC_DUMMY_BLOG) // 개발 앱 기기 확인용 — 서버에 쓰지 않고 앱 안 가짜 글(devFixtures)
      ? Promise.resolve<BlogPage>({ posts: DUMMY_POSTS.slice(0, limit) })
      : request<BlogPage>(`/api/app/blog/posts?limit=${limit}`),
};

// ── AI 동의(PR-H) — 시행일 전이면 503(서버 문구가 날짜를 낸다). 옛 글 경로는 부르지 않는다(D9 · REQ-224 — 기기 칸 옮기기만 예외) ──
export const writing = {
  consent: (agree: boolean) => request<ConsentView>('/api/app/ai-consent', { method: 'PUT', body: { agree } }),
};

// ── 설정 · 로그아웃 · 계정 삭제(PR-I) — 동의 거두기는 writing.consent(false). 탈퇴 토큰은 Apple 창에서 방금 받은 것(저장하지 않는다) ──
export const account = {
  logout: () => request<void>('/api/app/logout', { method: 'POST' }),
  remove: (body: DeleteRequest) => request<void>('/api/app/account/delete', { body }),
  consent: () => request<ConsentView>('/api/app/ai-consent'),
};

// ── 공부 타이머 · 공부 서재(PR-S1) — 회당 시간 · 회독 문은 부르지 않는다(v1 REQ-98 — 금지 표). 공부 화면은 대시보드 study로 그린다 ──
export const study = {
  stop: () => request<unknown>('/api/study/stop', { body: {}, timeoutMs: MEASURE_TIMEOUT_MS }),
  finish: (b: FinishBody) => request<FinishResult>('/api/study/finish', { body: b, timeoutMs: MEASURE_TIMEOUT_MS }),
  /** 담기 화면의 「담음」 판정용(공부 서재 isbn) */
  shelf: () => request<StudyShelfResponse>('/api/study/books'),
  add: (body: StudyAddRequest) => request<StudyBook>('/api/study/books', { body }),
  /** 필기가 있으면 409 평문(서버 문구 그대로 보인다 — REQ-99) */
  remove: (id: number) => request<unknown>(`/api/study/books/${id}/delete`, { method: 'POST' }),
};

// ── 공부 필기(2026-12-21) — 웹 필기와 같은 장 · 같은 문(Bearer가 붙은 /api/**). 갱신은 imageAware를 늘 싣는다(사진 노드를 지키는 편집기) ──
export const studyNotes = {
  list: (bookId: number) => request<StudyNoteList>(`/api/study/notes?bookId=${bookId}`),
  get: (id: number) => request<StudyNoteView>(`/api/study/notes/${id}`, { timeoutMs: NOTE_TIMEOUT_MS }),
  create: (b: { bookId: number; title: string; body: string }) => request<StudyNoteView>('/api/study/notes', { body: b }),
  update: (id: number, b: { title: string; body: string; revision: number; imageAware: true }) =>
    request<StudyNoteView>(`/api/study/notes/${id}`, { body: b }),
  /** 본문을 다 비운 장 — 판을 실어 지운다(다른 기기가 고쳤으면 409) */
  remove: (id: number, revision: number) => request<unknown>(`/api/study/notes/${id}/delete`, { body: { revision } }),
};
