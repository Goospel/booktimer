// 앱이 부르는 경로의 응답형만(v1 §5.2). 단일 출처는 서버 record다.

/** `AppAuthApiController.Intent` */
export type AppleIntent = 'LOGIN' | 'REGISTER' | 'LINK';

/** `AppAuthApiController.AppAuthResponse` — registered가 false면 token·userId가 null이다. */
export interface AppAuthResponse {
  registered: boolean;
  token: string | null;
  created: boolean;
  webAccount: boolean;
  userId: number | null;
  /** 원 가입 경로(`AuthProvider` 이름) — 탈퇴 갈래(lib/deleteVia). 미가입이면 null */
  authProvider: string | null;
  appleLinked: boolean;
  googleLinked: boolean;
  unverifiedWebAccount: boolean;
}

/** `AppAccountApiController.ReauthRequest` — APPLE이면 authorizationCode, GOOGLE · KAKAO에 Apple이 붙었으면 apple* 둘(선택 — REQ-111). */
export interface DeleteRequest {
  provider: 'APPLE' | 'GOOGLE' | 'KAKAO';
  identityToken: string;
  authorizationCode?: string | null;
  appleIdentityToken?: string;
  appleAuthorizationCode?: string | null;
}

/** `DashboardApiController.BookOption` — 손으로 넣은 책이면 coverUrl · author가 null이다. */
export interface BookOption {
  id: number;
  title: string;
  coverUrl: string | null;
  author: string | null;
}

/**
 * `ContributionDay` — 잔디 한 칸 = 하루. date null = 빈 칸(앞날 · 가장자리). level 0 안 읽음 · 1~3 목표 미만 · 4 그날 목표를 채운 날.
 * ⚠️ `weeks[0]` = 최신 주(서버가 뒤집는다) — 순서를 가정하지 말고 날짜로 찾는다.
 */
export interface ContributionDay {
  date: string | null;
  totalSeconds: number;
  level: number;
  manual: boolean;
}

/**
 * `GET /api/dashboard`(`DashboardResponse`) 중 앱이 읽는 것만. 밀린 시간 필드는 일부러 없다(REQ-91 — 금지 표).
 * `todayReadSeconds`는 끝난 세션만이다 — 진행 중 몫은 앱이 얹는다(lib/goalProgress).
 */
export interface Dashboard {
  todayGoalSeconds: number;
  todayReadSeconds: number;
  hasActiveSession: boolean;
  activeStartedAt: string | null;
  activeBookTitle: string | null;
  activeBook: BookOption | null;
  readingBooks: BookOption[];
  wantToReadBooks: BookOption[];
  /** 쪽지 화면 오프라인 머리만 읽는다(REQ-391 — 측정 가게 캐시의 다 읽음 책). 서버는 늘 싣지만 옛 픽스처엔 없다 */
  finishedBooks?: BookOption[];
  recentBookId: number | null;
  /** 목표를 채운 날의 연속(REQ-89 — 서버 PR-F). 옛 서버엔 없다. weeks = 잔디 53주(큰 위젯 달력 — REQ-189) */
  graph: { goalStreak?: number; weeks?: ContributionDay[][] };
  /** 공부 모드(PR-S1 — `StudyApiController.StudyState`). 독서 · 공부는 서로를 막는다(409). */
  study: StudyState;
}

// ── 공부 타이머 · 공부 서재(PR-S1) — 회독 · 회당 시간 · 링크 필드는 일부러 없다(v1 REQ-98 — 금지 표) ──

/** `StudyBookApiController.StudyBookRow` 중 앱이 읽는 것만. totalSeconds 0 = 아직 안 잼. */
export interface StudyBook {
  id: number;
  title: string;
  author: string | null;
  coverUrl: string | null;
  isbn13: string | null;
  totalSeconds: number;
}

/** `StudyApiController.StudyState` 중 앱이 읽는 것만. todaySeconds는 끝난 세션만 — 진행 중 몫은 앱이 얹는다(lib/studyTimer). books = 등록 최신 먼저. */
export interface StudyState {
  hasActiveSession: boolean;
  activeStartedAt: string | null;
  todaySeconds: number;
  activeBook: StudyBook | null;
  recentBookId: number | null;
  books: StudyBook[];
}

/** 마감 문 본문(타이머 오프라인 T1 — `MeasureFinishApiController.FinishRequest`). 기기에서 누른 시각 그대로(밀리초 ISO) */
export interface FinishBody {
  startedAt: string;
  endedAt: string;
  bookId: number | null;
}
/** 마감 응답 — 걸친 다른 실측과 겹쳐 빼고 적은 초(REQ-354) */
export interface FinishResult {
  trimmedSeconds: number;
}

/** `StudyNoteApiController.NoteRow` — 목록 행(본문 없음 · updatedAt 내림차순). */
export interface StudyNoteRow {
  id: number;
  title: string | null;
  chars: number;
  preview: string;
  updatedAt: string;
}

export interface StudyNoteList {
  notes: StudyNoteRow[];
}

/** `StudyNoteApiController.NoteResponse` — 본문은 마크다운(웹 필기와 같은 장). */
export interface StudyNoteView {
  id: number;
  bookId: number;
  title: string | null;
  body: string;
  revision: number;
  updatedAt: string;
}

/** `StudyBookApiController.StudyShelfResponse` 중 앱이 읽는 것만 — 담기 화면의 「담음」 판정용. */
export interface StudyShelfResponse {
  books: StudyBook[];
}

/** `StudyBookApiController.AddRequest` 중 6필드 — 독서 담기의 상태 · 분류 · 출간일은 없다(linkUrl은 웹 「직접 추가」 전용). */
export interface StudyAddRequest {
  title: string;
  author: string | null;
  isbn13: string | null;
  coverUrl: string | null;
  publisher: string | null;
  purchaseLink: string | null;
}

/** `WritingApiController.DraftSummary` — 책이 풀린 글이면 bookId · bookTitle이 null, 제목은 비어 있을 수 있다. */
export interface DraftSummary {
  id: number;
  bookId: number | null;
  bookTitle: string | null;
  title: string | null;
  /** 첫 비공백 줄 80자 */
  preview: string;
  chars: number;
  updatedAt: string;
  exported: boolean;
}

// ── 서재 · 책 담기 · 책 재료 · 여백(PR-G) ─────────────────────────────────────

/** `book.BookStatus` enum 이름. 화면 낱말은 앱 것(lib/shelf `SECTIONS`) — 서버 `statusLabel`은 읽지 않는다. */
export type ShelfStatus = 'READING' | 'FINISHED' | 'WANT_TO_READ';

/** `BookApiController.MyBookSummary` 중 앱이 읽는 것만(statusLabel · 공개 바꾸기 필드 없음). */
export interface MyBookSummary {
  id: number;
  title: string;
  author: string | null;
  coverUrl: string | null;
  status: ShelfStatus;
  isPublic: boolean;
  seconds: number;
  storyCount: number;
}

/** `BookApiController.ShelfResponse` — 독서 서재 책만(공부 서재는 따로). */
export interface ShelfResponse {
  books: MyBookSummary[];
}

/** `BookApiController.SearchRow` — ⚠️ author는 원문(저장값), authorShort는 목록 표시용이다. */
export interface SearchRow {
  title: string;
  author: string | null;
  authorShort: string | null;
  isbn13: string | null;
  coverUrl: string | null;
  publisher: string | null;
  purchaseLink: string | null;
  category: string | null;
  pubDate: string | null;
  owned: boolean;
}

export interface SearchResponse {
  results: SearchRow[];
}

/** `BookApiController.AddRequest` — status가 없으면 서버가 WANT_TO_READ로 담는다. */
export interface AddRequest {
  title: string;
  author: string | null;
  isbn13: string | null;
  coverUrl: string | null;
  publisher: string | null;
  purchaseLink: string | null;
  category: string | null;
  pubDate: string | null;
  status: ShelfStatus;
}

/** `writing.BookLine` */
export interface BookLine {
  id: number;
  title: string;
  author: string | null;
  coverUrl: string | null;
  status: ShelfStatus;
  readSeconds: number;
  sessions: number;
  isPublic: boolean;
}

/** `WritingApiController.MarginItem` — 생각(text)은 비어 있을 수 있다(인용만 남긴 여백 — REQ-93). */
export interface MarginItem {
  id: number;
  quote: string | null;
  text: string | null;
  createdAt: string;
}

/**
 * `WritingApiController.MaterialsView` 중 앱이 읽는 것만. 여백은 최근순(최대 200).
 * aiIncluded = AI에 보내는 여백 수 · aiExcluded = 상한에 걸려 빠지는 수(「재료 N개 중 M개를 보냈어요」).
 */
export interface MaterialsView {
  book: BookLine;
  margins: MarginItem[];
  aiIncluded: number;
  aiExcluded: number;
  drafts: DraftSummary[];
  aiConsent: boolean;
}

// ── 글쓰기 · AI 질문(PR-H) — 서버 WritingApiController · QuestionLog record 그대로 ──────

/** `writing.Step` */
export type Step = 'ASK' | 'FOLLOW';

/** `writing.Question` — anchor = 재료 · 사용자 글에서 그대로 따온 조각(없으면 null) */
export interface Question {
  text: string;
  anchor: string | null;
}

/** `QuestionLog.Round` — focus = FOLLOW가 답하던 질문 */
export interface Round {
  step: Step;
  at: string;
  focus: string | null;
  bodyChars: number;
  questions: Question[];
  /** 부를 때의 차례 수 = 채팅에서 이 라운드의 자리(여백 채팅 REQ-706). 없거나 null = 옛 라운드 — bodyChars로 자리를 정한다(REQ-714) */
  after?: number | null;
}

/** `writing.QuestionLog` — rounds는 먼저 받은 것부터, 비어 있어도 null이 아니다. */
export interface QuestionLog {
  rounds: Round[];
}

/** `WritingApiController.DraftView` — 글 한 편(본문 포함). 책이 풀린 글이면 bookId · bookTitle이 null. */
export interface DraftView {
  id: number;
  bookId: number | null;
  bookTitle: string | null;
  title: string | null;
  body: string;
  revision: number;
  questions: QuestionLog;
  aiUpdatedAt: string | null;
  aiRemainingToday: number;
  aiConsent: boolean;
  /**
   * 옮긴 쪽지 id(책생글 M1 · J5) · 안 옮긴 빈 글은 null. 필드가 <b>없으면</b> M1 전 서버다 — 기기 칸 옮기기가 그 칸을 건드리지 않는다(J96).
   * 그래서 선택 필드다(`'movedTo' in d`로 가른다).
   */
  movedTo?: number | null;
}

// ── 여백 쪽지(책생글 「여백 + 블로그」 M1) — 서버 AppMarginApiController record 그대로 ──────

/**
 * `AppMarginApiController.MarginSummary` — 목록 한 줄(생각 본문 없음). preview = 생각의 공백 · 줄바꿈 덩어리를 공백 하나로 접은 앞 80자
 * (앱은 다시 접지 않는다 — F1 확인 질문 3). quoteSource = 옮긴 문장의 『제목』 · 저자 스냅샷(서재 「책 없는 여백」 출처 줄 — J84).
 */
export interface MarginSummary {
  id: number;
  bookId: number | null;
  quote: string | null;
  quoteSource: string | null;
  preview: string;
  chars: number;
  hasAi: boolean;
  exported: boolean;
  createdAt: string;
  updatedAt: string;
}

/** `AppMarginApiController.MarginView` — 쪽지 한 장. 책 없는 쪽지면 bookId · bookTitle이 null. quoteSource = 옮긴 문장의 『제목』 · 저자 스냅샷(J84). */
export interface MarginView {
  id: number;
  bookId: number | null;
  bookTitle: string | null;
  quote: string | null;
  quoteSource: string | null;
  text: string;
  revision: number;
  questions: QuestionLog;
  aiUpdatedAt: string | null;
  aiRemainingToday: number;
  aiConsent: boolean;
  exported: boolean;
  createdAt: string;
  updatedAt: string;
  /** 차례 · 아직 안 보낸 입력칸 글(여백 채팅 REQ-700). <b>없으면</b> 차례를 모르는 서버(되돌림)다 — 글 전체를 옛 칸으로 받는다(REQ-748 · slotOf) */
  turns?: Turn[];
  unsent?: string;
}

/** `NoteTurns.Turn` — 차례 = 보내기 한 번. round · question = 질문 기록 rounds[round].questions[question](둘 다 있거나 둘 다 null) — 질문 글자는 없다(R-12 · REQ-221). */
export interface Turn {
  text: string;
  round: number | null;
  question: number | null;
}

/** `AppMarginApiController.CreateMargin` — bookId 없으면 책 없는 쪽지(C9 · 옮긴 문장은 400). turns가 있으면 서버가 text를 차례에서 만든다(REQ-701). */
export interface CreateMargin {
  bookId: number | null;
  quote: string | null;
  text: string;
  turns?: Turn[];
  unsent?: string;
}

/**
 * `AppMarginApiController.EditMargin` — revision이 서버와 다르면 409. exported는 공유 시트 sharedAction일 때만 true(C8).
 * turns가 있으면 서버가 text를 차례에서 만든다(REQ-701) · 없으면 옛 고치기(REQ-704). 앱은 이은 글도 text에 늘 함께 싣는다(되돌린 서버 — REQ-748).
 */
export interface EditMargin {
  quote: string | null;
  text: string;
  revision: number;
  exported?: boolean;
  turns?: Turn[];
  unsent?: string;
}

/** `WritingAiService.AiView` — 본문 · 제목 · revision이 없다(REQ-47). */
export interface AiView {
  questions: QuestionLog;
  aiUpdatedAt: string;
  aiRemainingToday: number;
}

/** `WritingApiController.SaveDraft` — exported는 공유 시트 sharedAction일 때만 true. */
export interface SaveDraft {
  title: string;
  body: string;
  revision: number;
  exported?: boolean;
}

/** `WritingApiController.ConsentView` */
export interface ConsentView {
  aiConsent: boolean;
  aiConsentAt: string | null;
}

/** `BlogViews.PostRow` 중 앱이 읽는 것만(mine은 A4가 더한다). 올린 글만 실린다 — authorName은 블로그 이름 */
export interface BlogPostRow {
  id: number;
  title: string;
  authorName: string;
  publishedAt: string;
}

/** `BlogViews.Page` 중 앱이 읽는 것만(next는 A4가 더한다) */
export interface BlogPage {
  posts: BlogPostRow[];
}
