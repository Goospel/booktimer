// 쪽지 화면 — 올빼미 채팅(여백 채팅 설계 2026-12-13 §5.4 · 시안 23 — 옛 틀 A1 설계 §5.1 · §5.5 · F1 사양 §4.4). 라우트 `margin/<책 id | none>?note=<id>`.
// 틀: 머리 → 대화 목록(옮긴 문장 · 내 차례 · 올빼미 차례 · 고르는 중) → 알림 줄 · 남은 횟수 → 「질문 받기」 → 입력칸(Composer 하나 — REQ-730).
// 보내기 = 입력칸 글이 새 차례가 된다 → 올빼미가 이어서 묻는다(nextAi). 차례에는 질문 글자가 없고 질문 기록의 번호만 있다(REQ-221 · 729).
// 저장은 자동이다(1.5초 · 판 대조 · 기기 칸 `margin:` — J80). 칸 = { title: 옮긴 문장 · body: 입력칸 글(unsent) · turns: 차례 }.
// 입력은 비제어다(한글 조합 보호). 글을 갈아 끼울 때만 key로 다시 마운트한다(충돌 · 말로 쓰기 · 보내기 · 고치기 — REQ-730).
// 들어올 때 키보드를 올리지 않는다 · 시트는 누른 뒤에만 뜬다(진입 직후 덮는 것 0).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  type KeyboardEvent,
  LayoutAnimation,
  Linking,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  Share,
  type TextInputInstance,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { account, ApiError, failText, library, margins, NetworkError, session, writing } from '../../api/client';
import type { MarginView, MaterialsView, Question, QuestionLog, Step } from '../../api/types';
import { MineTurn, QuoteBlock, Thinking } from '../../components/ChatTurns';
import { Composer } from '../../components/Composer';
import { ConsentSheet } from '../../components/ConsentSheet';
import { OwlTurn } from '../../components/OwlTurn';
import { Button, Notice, readColumn, Screen, Txt } from '../../components/ui';
import { AI_OFFLINE, ROUNDS_MAX, sendAiStep, singleFlight } from '../../lib/aiStep';
import {
  aboutOf,
  askButton,
  canDictate,
  canSend,
  type ChatDoc,
  chatDoc,
  chatItems,
  composerMax,
  editHead,
  hitOf,
  joinText,
  nextAi,
  noticeFor,
  openPick,
  owlView,
  sendTurn,
  type Target,
  togglePick,
  toolHint,
  typedOf,
  withTyped,
} from '../../lib/chat';
import { appendSpoken, FAILURE_NOTICE, speechHints } from '../../lib/dictation';
import {
  adoptNewNote,
  AUTOSAVE_MS,
  deviceLog,
  draftSync,
  isGone,
  keepLog,
  newNoteKey,
  type NewNoteSlot,
  revisionOrThrow,
  type SaveOutcome,
  shouldDiscard,
  startNewNote,
  type SyncDoc,
} from '../../lib/draftSync';
import { bookSourceLine, buildNoteExport, shouldMarkExported } from '../../lib/exportText';
import { haptic, kindOf } from '../../lib/haptics';
import { javaStrip } from '../../lib/javaStrip';
import {
  cachedBook,
  cachedHead,
  canSaveMargin,
  hasQuoteField,
  keepConflict,
  keptDoc,
  leaveAction,
  noteEditBody,
  noteHead,
  noteMaxLength,
  noteRoute,
  pendingLeave,
  readNote,
  runLeave,
  savedNotice,
  slotOf,
  staleEmpty,
} from '../../lib/marginSave';
import { measureStore } from '../../lib/measureSync';
import { openUrl } from '../../lib/openUrl';
import { pickPatch } from '../../lib/questions';
import { useDictation } from '../../lib/useDictation';
import { color, layout, space } from '../../theme/tokens';

type NoticeState = { message: string; tone?: 'info' | 'error'; action?: { label: string; onPress: () => void } } | null;
type Sync = ReturnType<typeof draftSync>;
/** 머리 · 옮긴 문장 블록 · 내보내기 책 줄 — 새 쪽지는 첫 저장 전까지 서버 쪽지(note)가 없다. */
type Head = { bookTitle: string | null; bookLine: string | null; quoteSource: string | null; field: boolean };

const OFFLINE_SAVE = '인터넷에 연결되지 않았어요 — 쓴 쪽지는 이 기기에 남아 있고, 연결되면 저장해요';
const MISMATCH = '서버에 저장된 쪽지가 이 기기 것과 달라요 — 이 기기 것은 지우지 않았어요';
const SAVE_FAIL = '쪽지를 저장하지 못했어요 — 잠시 뒤 다시 해 주세요';
const OFFLINE_OPEN = '인터넷에 연결되지 않아 이 기기에 남은 쪽지를 열었어요 — 다른 기기에서 고친 내용은 연결된 뒤에 보여요';
const CONFLICT_BODY = '둘 다 남기면 그쪽 것은 새 쪽지로 남아요 — 한쪽만 고르면 다른 쪽 내용은 사라져요';
const BOTH_KEPT = '다른 기기에서 고친 것은 새 쪽지로 남겼어요';
const GONE: NonNullable<NoticeState> = { message: '쪽지를 찾을 수 없어요', tone: 'error', action: { label: '돌아가기', onPress: () => router.back() } };
const EMPTY_DOC: ChatDoc = { turns: [], unsent: '' };
const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));
/** 칸(draftSync)은 제목 · 본문 꼴이다 — 쪽지는 title = 옮긴 문장 · body = 입력칸 글(차례가 있으면) 또는 옛 글 전체(slotOf — REQ-748). */
const toDoc = (v: MarginView): SyncDoc => ({ id: v.id, title: v.quote ?? '', revision: v.revision, ...slotOf(v) });

export default function MarginNote() {
  const params = useLocalSearchParams<{ bookId: string; note?: string }>();
  const [route] = useState(() => noteRoute(params)); // 첫 저장 뒤에도 라우트를 바꾸지 않는다(다시 읽지 않게)
  const headerHeight = useHeaderHeight(); // 유리 머리(headerTransparent) — 상태바 포함 높이
  const [note, setNote] = useState<MarginView | null>(null); // 서버 쪽 사실(질문 기록 · 남은 몫 · 동의) — 글은 편집기가 쥔다
  const [keptLog, setKeptLog] = useState<QuestionLog | null>(null); // 오프라인으로 열면 기기에 둔 질문 기록 사본(REQ-754)
  const [head, setHead] = useState<Head | null>(null);
  const [materials, setMaterials] = useState<{ included: number; excluded: number } | null>(null);
  const [userConsent, setUserConsent] = useState<boolean | null>(null); // 새 쪽지의 도구 줄 힌트(재료 응답 · 책 없으면 동의 응답) — 서버 쪽지가 서면 note.aiConsent가 이긴다
  const [loadError, setLoadError] = useState<{ message: string; notFound: boolean } | null>(null);
  const [initial, setInitial] = useState<{ doc: ChatDoc; quote: string }>({ doc: EMPTY_DOC, quote: '' });
  const live = useRef(initial); // 지금 입력칸의 처음 값 — 다시 마운트하기 전 옛 입력칸에서 늦게 온 글자를 버린다(setInitial마다 함께)
  const [maxText, setMaxText] = useState(noteMaxLength(''));
  const [editorKey, setEditorKey] = useState(0);
  const [doc, setDoc] = useState<ChatDoc>(EMPTY_DOC);
  const [quoteText, setQuoteText] = useState('');
  const [target, setTarget] = useState<Target>('unsent');
  const [focus, setFocus] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<Step | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [sheet, setSheet] = useState<'consent' | null>(null);
  const [consentBusy, setConsentBusy] = useState(false);
  const [keyboard, setKeyboard] = useState(false);

  const sync = useRef<Sync | null>(null);
  const userIdRef = useRef(0);
  const noteId = useRef<number | null>(route.noteId);
  const serverRef = useRef<MarginView | null>(null);
  const fieldRef = useRef(false);
  const loadedQuote = useRef<string | null>(null);
  const quoteRef = useRef('');
  const docRef = useRef<ChatDoc>(EMPTY_DOC);
  const targetRef = useRef<Target>('unsent');
  const editOrig = useRef(''); // 고치기 시작 때 글 — 지우기 확인에서 「취소」면 되돌린다
  const focusRef = useRef<string | null>(null);
  const roundsRef = useRef(0);
  const caret = useRef(0);
  const restoreCaret = useRef<number | null>(null);
  const kbUp = useRef(false); // 키보드 보임(곡선을 보임이 바뀔 때만 걸려고)
  const composer = useRef<TextInputInstance>(null);
  const list = useRef<ScrollViewInstance>(null);
  const stick = useRef(true); // 다음 내용 크기 변화 때 끝으로
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const offlineShown = useRef(false);
  const conflictOpen = useRef(false);
  const unreadTheirs = useRef(false); // 409를 받고 그쪽 판을 아직 못 읽었다 — 칸보다 새 판이 있는데 판 번호를 모른다(떠날 때 지우지 않는다 · REQ-401 · 402)
  const pending = useRef<{ step: Step; focus: string | null } | null>(null);
  const waitingRef = useRef(false); // 보내는 중에 떠나면 빈 쪽지여도 지우지 않는다 — 서버가 이미 몫을 깎았다
  const edited = useRef(false); // 이 방문에서 무엇을 썼는가 — 돌아간 화면의 「여백을 남겼어요」
  const localId = useRef<string | null>(null); // 새 쪽지 칸(첫 저장 전)
  const newSlotChain = useRef<Promise<unknown>>(Promise.resolve());
  const creating = useRef<Promise<SaveOutcome> | null>(null);
  const fromDevice = useRef(false); // 기존 쪽지를 서버 판 없이 이 기기 칸으로 열었다(REQ-392)
  const gone = useRef(false); // 다른 곳에서 지운 쪽지 — 칸을 버렸다(J97 · P7). 그 뒤 저장은 칸이 없어 늘 실패다
  const aiOnce = useRef(singleFlight()).current; // AI 보내기는 한 번에 하나 — 새 쪽지 첫 POST 중 두 번 눌러도 요청 하나(A1 리뷰 13)
  const bookRef = useRef<{ title: string; author: string | null } | null>(null); // 말로 쓰기 어휘 힌트(제목 · 저자)
  const dict = useDictation({
    hints: speechHints(bookRef.current),
    onText: putSpoken,
    onFailure: (f) => {
      const n = FAILURE_NOTICE[f];
      setNotice({ message: n.message, tone: n.tone, action: n.settings ? { label: '설정 열기', onPress: () => void Linking.openSettings() } : undefined });
    },
  });
  const locked = dict.state !== 'idle'; // 시작 중부터 — 권한 창 · 시작 사이에 칸을 눌러 키보드가 오르지 않게(REQ-509)

  /** 쪽지 전체 글 — 빈 판정 · 새 쪽지 칸 · 내보내기 · 상한은 이것만 읽는다(REQ-747) */
  const noteText = () => joinText(docRef.current);

  /** 글을 갈아 끼운다(불러오기 · 충돌 · 보내기 · 말로 쓰기) — 다음 Composer 마운트의 처음 값까지 */
  function applyDoc(d: ChatDoc, quote = quoteRef.current) {
    docRef.current = d;
    quoteRef.current = quote;
    setDoc(d);
    setQuoteText(quote);
    setInitial((live.current = { doc: d, quote }));
  }

  function takeServer(v: MarginView) {
    serverRef.current = v;
    loadedQuote.current = v.quote;
    roundsRef.current = v.questions.rounds.length;
    setNote(v);
    setHead((h) => (h ? { ...h, quoteSource: v.quoteSource } : h));
    setNotice((n) => (n?.message === OFFLINE_OPEN ? null : n)); // 서버 판이 섰다 = 연결됐다 — 자동저장 첫 PUT · 충돌 GET 어느 길이든 오프라인 열기 알림을 걷는다(REQ-393)
    unreadTheirs.current = false; // 서버 판을 읽었다 — 떠날 때는 칸의 판을 이 판과 대조한다(REQ-400 · 401)
  }

  /** 재료 줄(「재료 N개 중 M개」) · 내보내기 책 줄 · 캐시에 없던 제목 — 못 읽어도 쪽지는 쓴다 */
  function takeMaterials(m: MaterialsView) {
    bookRef.current = m.book;
    setMaterials({ included: m.aiIncluded, excluded: m.aiExcluded });
    setUserConsent(m.aiConsent);
    setHead((h) => (h ? { ...h, bookTitle: m.book.title, bookLine: bookSourceLine(m.book) } : h));
  }

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const userId = (await session.userId()) ?? 0;
      userIdRef.current = userId;
      const s = draftSync({
        kv: AsyncStorage,
        userId,
        prefix: 'margin',
        put: async (id, b) => {
          const v = await margins.edit(
            id,
            noteEditBody({ field: fieldRef.current, quote: b.title, text: b.body, revision: b.revision, loadedQuote: loadedQuote.current, exported: b.exported, turns: b.turns }),
          );
          if (serverRef.current === null) {
            takeServer(v); // 기기 칸으로 연 쪽지가 처음 서버에 닿았다 — 질문 기록 · 동의 · 남은 몫을 켜고 오프라인 열기 알림을 걷는다(REQ-393)
          } else {
            serverRef.current = v; // 그 뒤 PUT은 판 · 옮긴 문장만 — 질문 응답과 엇갈려 기록이 줄지 않게(설계 §5.3)
            loadedQuote.current = v.quote;
          }
          // 서버는 조각마다 Java strip으로 앞뒤 공백을 걷는다 — 그 차이만이면 보낸 칸을 그대로 둬 「서버와 달라요」를 띄우지 않는다(REQ-722 · 748)
          return { ...toDoc(v), ...keptDoc(b, v) };
        },
      });
      const book = route.bookId === null ? null : cachedBook(measureStore.get()?.base?.d, route.bookId); // 오프라인에도 머리(REQ-391)
      bookRef.current = book;
      if (route.noteId !== null) {
        const id = route.noteId;
        const v = await readNote(() => margins.get(id), () => s.drop(id)); // 연결 실패만 null — 이 기기 칸으로 연다(REQ-392) · 404는 칸을 버리고 던진다(J97)
        let slot = v ? await s.open(toDoc(v)) : await s.local(id);
        if (slot === null) throw new NetworkError(); // 이 기기에서 연 적 없는 쪽지 — 지금처럼 「다시 불러오기」
        if (v && staleEmpty(slot, v.revision, v.questions.rounds.length)) slot = await s.takeTheirs(id, toDoc(v)); // 다른 기기가 고친 뒤의 빈 칸 — 그리기 전에 서버 글로(REQ-398)
        const log = v?.questions ?? (await deviceLog(AsyncStorage, userId, id));
        if (!v) setKeptLog(log); // 서버 판이 없으면 기기 사본 — applyDoc과 한 번에 그려 라벨이 깜빡이지 않는다(REQ-754)
        const h = v
          ? { bookTitle: v.bookTitle, bookLine: null, quoteSource: v.quoteSource, field: hasQuoteField(v) }
          : { ...cachedHead({ bookId: route.bookId, book, quote: slot.title }), quoteSource: null };
        fieldRef.current = h.field;
        if (v) takeServer(v);
        setHead(h);
        const opened = chatDoc(slot);
        const picked = openPick(log ?? { rounds: [] }, opened, slot.focus); // 다른 기기 · 앱을 다시 켠 뒤에도 답이 질문 참조를 잃지 않게(REQ-715)
        setFocus(picked);
        focusRef.current = picked;
        setMaxText(noteMaxLength(v?.text ?? joinText(opened)));
        applyDoc(opened, slot.title);
        sync.current = s; // 불러온 뒤에야 잡는다 — 불러오는 중 · 오류 뒤에 떠나면 정리가 일찍 빠진다(v1 순서 · A1 리뷰 1)
        if (!v) {
          fromDevice.current = true;
          setNotice({ message: OFFLINE_OPEN }); // 흐름 안 한 번(REQ-392)
        }
        const bookId = v ? v.bookId : route.bookId;
        if (bookId !== null) void library.materials(bookId).then(takeMaterials, () => undefined); // 못 읽어도 쪽지는 쓴다
        if (v && slot.dirty) void save(); // 저장 안 된 기기 글이 서버보다 앞이다 — 바로 한 번. 오프라인으로 열었으면 보내지 않는다(실패할 저장이 알림을 덮는다)
      } else if (route.bookId !== null) {
        sync.current = s; // 새 쪽지 — createFirst가 쓴다
        fieldRef.current = true;
        setHead({ ...cachedHead({ bookId: route.bookId, book, quote: '' }), quoteSource: null }); // 재료를 기다리지 않는다(REQ-391)
        void library.materials(route.bookId).then(takeMaterials, (e) => {
          if (e instanceof ApiError && e.status === 404) {
            setHead(null); // 지운 책 — 지금처럼 「돌아가기」
            setLoadError({ message: e.message, notFound: true });
          }
        });
      } else {
        sync.current = s;
        fieldRef.current = false; // 책 없는 새 쪽지 — 옮긴 문장 블록이 없다(J84)
        setHead({ bookTitle: null, bookLine: null, quoteSource: null, field: false });
        void account.consent().then((c) => setUserConsent(c.aiConsent), () => undefined); // 재료를 안 부르는 갈래 — 동의만 따로 안다 · 못 읽으면 약속하지 않는 쪽(false)
      }
    } catch (e) {
      setLoadError({ message: e instanceof Error ? e.message : String(e), notFound: e instanceof ApiError && e.status === 404 });
    }
  }, [route]); // save는 ref만 읽는다

  useEffect(() => {
    void load();
  }, [load]);

  // 서버 질문 기록 → 기기 사본(REQ-754) — 열기 · 질문 도착 · 오프라인 뒤 첫 연결이 questions를 새 객체로 바꿀 때만 쓴다(동의만 바뀌면 같은 객체)
  useEffect(() => {
    if (note !== null) void keepLog(AsyncStorage, userIdRef.current, note.id, note.questions);
  }, [note?.questions]);

  // 키보드가 오르내리면 입력칸 · 목록 높이가 바뀐다 — 그 커밋은 키보드 곡선 하나로 움직인다(KAV와 같은 설정 · 계획 D9 · REQ-474)
  useEffect(() => {
    const curve = (e: KeyboardEvent) => {
      if (!e.duration) return;
      const type = LayoutAnimation.Types[e.easing as keyof typeof LayoutAnimation.Types] ?? 'keyboard';
      LayoutAnimation.configureNext({ duration: e.duration, update: { duration: e.duration, type }, create: { type, property: 'opacity' }, delete: { type, property: 'opacity' } });
    };
    const on = (up: boolean) => (e: KeyboardEvent) => {
      if (up !== kbUp.current) curve(e); // 칸만 옮길 때 다시 오는 keyboardWillShow는 곡선을 걸지 않는다 — 남은 설정이 다음 커밋에 실리지 않게(KAV와 같은 조건)
      kbUp.current = up;
      setKeyboard(up);
    };
    const show = Keyboard.addListener('keyboardWillShow', on(true));
    const hide = Keyboard.addListener('keyboardWillHide', on(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // 앱이 뒤로 가거나 돌아오면 저장 · 떠날 때 남은 저장을 보내고(기다리지 않음) 빈 쪽지는 지운다(새 쪽지면 칸만 버린다 — F1 §4.4-7)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => (st === 'background' || st === 'active') && void save());
    return () => {
      sub.remove();
      dict.commitNow(); // 듣는 중 떠나면 들은 말을 먼저 넣는다 — 아래 판정 · 떠날 때 저장이 그 글로 한다(REQ-508)
      if (timer.current) clearTimeout(timer.current);
      const s = sync.current;
      if (!s) return;
      const empty = shouldDiscard({ title: quoteRef.current, body: noteText(), rounds: roundsRef.current });
      // 판정 → 효과 → 돌아간 목록이 기다릴 약속(create가 실패하면 새 쪽지 칸이 남아 다음 실행에 보낸다 — J100)
      pendingLeave.set(
        runLeave(
          leaveAction({
            loaded: route.noteId === null || serverRef.current !== null || fromDevice.current, // 기기 칸으로 연 쪽지는 편집기에 칸의 진짜 글이 있다
            empty,
            waiting: waitingRef.current,
            noteId: noteId.current,
            creating: creating.current !== null,
            device: fromDevice.current && serverRef.current === null, // 그 방문에서 서버 판을 못 받았다 — 빈 쪽지도 지우지 않는다(REQ-395)
          }),
          // 지우기 전 칸 읽기 · 이 기기가 아는 서버 판(정리 때 동기로 잡는다 — 409 뒤 못 읽었으면 null · REQ-400 · 401)
          { dropNewSlot, createFirst, del: margins.delete, drop: s.drop, flush: (n) => s.flush(n), noteId: () => noteId.current, local: s.local, seen: unreadTheirs.current ? null : (serverRef.current?.revision ?? null) },
        ),
      );
      if (!(empty && !waitingRef.current) && edited.current && !gone.current) savedNotice.mark(); // 버린 글을 남겼다고 하지 않는다(REQ-399)
    };
  }, []);

  // 다시 마운트한 입력칸에 포커스 + 커서(고치기 시작 · 「그쪽 불러오기」) — 커서가 없으면 키보드를 올리지 않는다
  useEffect(() => {
    const c = restoreCaret.current;
    if (c === null) return;
    restoreCaret.current = null;
    requestAnimationFrame(() => {
      composer.current?.focus();
      composer.current?.setSelection(c, c);
    });
  }, [editorKey]);

  // ── 새 쪽지 칸(J80 · J99 ③) — 첫 글자부터 기기에 둔다. 칸 쓰기는 한 줄로 세운다(칸이 둘 생기지 않게) ──
  const newSlot = (): NewNoteSlot & { focus: string | null } => ({
    bookId: route.bookId,
    quote: fieldRef.current && quoteRef.current.trim() !== '' ? quoteRef.current : null,
    text: noteText(),
    turns: docRef.current.turns,
    unsent: docRef.current.unsent,
    dirty: true,
    focus: focusRef.current,
  });
  function queueNewSlot() {
    newSlotChain.current = newSlotChain.current
      .then(async () => {
        if (noteId.current !== null) return;
        if (localId.current === null) localId.current = await startNewNote(AsyncStorage, userIdRef.current, newSlot());
        else await AsyncStorage.setItem(newNoteKey(userIdRef.current, localId.current), JSON.stringify(newSlot()));
      })
      .catch(() => undefined);
  }
  async function dropNewSlot() {
    await newSlotChain.current;
    if (localId.current !== null) await AsyncStorage.removeItem(newNoteKey(userIdRef.current, localId.current));
    localId.current = null;
  }

  /** 첫 저장 = 쪽지 만들기(J6). 한 번에 하나 — 만드는 중에 또 부르면 같은 결과를 기다린다. */
  function createFirst(): Promise<SaveOutcome> {
    if (creating.current) return creating.current;
    const run = (async (): Promise<SaveOutcome> => {
      const sent = { quote: quoteRef.current, doc: docRef.current };
      let v: MarginView;
      try {
        v = await margins.add({ bookId: route.bookId, quote: newSlot().quote, text: joinText(sent.doc), turns: sent.doc.turns, unsent: sent.doc.unsent });
      } catch (e) {
        if (e instanceof NetworkError) return { kind: 'offline' };
        return { kind: 'error', message: failText(e, SAVE_FAIL), cause: e };
      }
      await newSlotChain.current;
      // adopt를 기다리기 전에 넘긴다 — 그사이 편집은 큐에서 일찍 빠지고(새 쪽지 칸을 되살리지 않는다) 아래 「더 쓴 것」 대조가 id 칸에 얹는다(A1 리뷰 6)
      const lid = localId.current;
      localId.current = null;
      noteId.current = v.id;
      if (lid !== null) await adoptNewNote(AsyncStorage, userIdRef.current, lid, v.id);
      const s = sync.current!;
      await s.takeTheirs(v.id, toDoc(v)); // 칸 = 서버 글(새 쪽지 칸의 고른 질문은 남는다)
      takeServer(v);
      if (quoteRef.current !== sent.quote || docRef.current !== sent.doc) {
        // 만드는 동안 더 쓴 것 — 그 쪽지 칸에 얹고 다음 저장에 보낸다(문서는 바꿀 때마다 새 객체라 동일성으로 본다)
        await s.edit(v.id, { title: quoteRef.current, body: docRef.current.unsent, turns: docRef.current.turns });
        scheduleSave();
      }
      return { kind: 'saved', revision: v.revision };
    })();
    creating.current = run;
    void run.finally(() => {
      creating.current = null;
    });
    return run;
  }

  function onOutcome(r: SaveOutcome) {
    if (gone.current || r.kind === 'gone') {
      gone.current = true;
      setNotice(GONE); // 다음 실패 문구로 덮지 않는다 — 입력칸을 눌러 걷혀도 다음 저장이 다시 띄운다(REQ-399)
      return;
    }
    if (r.kind === 'saved') {
      offlineShown.current = false;
      setNotice((n) => (n?.message === OFFLINE_SAVE ? null : n)); // 실패 띠는 다음 성공에 걷는다(REQ-397)
    } else if (r.kind === 'mismatch') setNotice({ message: MISMATCH });
    else if (r.kind === 'offline' && !offlineShown.current) {
      offlineShown.current = true;
      setNotice({ message: OFFLINE_SAVE });
    } else if (r.kind === 'conflict') askConflict();
    else if (r.kind === 'error') setNotice({ message: r.message, tone: 'error' });
  }

  async function save(opts?: { exported?: boolean }): Promise<SaveOutcome | null> {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const s = sync.current;
    if (!s) return null;
    // 빈 쪽지는 보내지 않는다(서버 400) — 떠날 때 지운다. 받은 질문이 있으면 원가가 든 쪽지라 빈 채로도 남는다
    if (shouldDiscard({ title: quoteRef.current, body: noteText(), rounds: roundsRef.current })) return null;
    const id = noteId.current;
    // 새 쪽지 · 만드는 중(noteId는 섰지만 id 칸을 옮기는 중)이면 그 약속을 기다린 뒤 「만드는 동안 더 쓴 것」을 flush한다 —
    // 없는 id 칸 flush의 거짓 「저장하지 못했어요」(재리뷰 B)와 AI가 그 PUT보다 먼저 옛 판으로 나가는 것(3차 1 · v1 REQ-36)을 함께 막는다.
    // 만드는 동안 다 지웠으면 flush하지 않는다 — 빈 PUT은 서버 400 오류 알림이 된다. 떠날 때 runLeave가 지운다(4차)
    const r =
      id === null || creating.current
        ? await createFirst().then((c) =>
            (c.kind === 'saved' && noteId.current !== null && !shouldDiscard({ title: quoteRef.current, body: noteText(), rounds: roundsRef.current })
              ? s.flush(noteId.current, opts)
              : c),
          )
        : await s.flush(id, opts);
    onOutcome(r);
    return r;
  }

  function scheduleSave() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), AUTOSAVE_MS);
  }

  function edit(patch: { quote: string } | { doc: ChatDoc }) {
    edited.current = true;
    const id = noteId.current;
    if (id === null) queueNewSlot();
    else void sync.current?.edit(id, 'quote' in patch ? { title: patch.quote } : { body: patch.doc.unsent, turns: patch.doc.turns }); // 차례와 입력칸 글을 늘 함께(REQ-712)
    scheduleSave(); // 서버에는 1.5초 뒤
  }

  /** Composer onChangeText — 비제어 입력이라 상태만 따라간다(다시 마운트하지 않는다) */
  function onType(t: string) {
    if (targetRef.current === 'quote') {
      quoteRef.current = t;
      setQuoteText(t);
      edit({ quote: t });
      return;
    }
    const next = withTyped(docRef.current, targetRef.current, t);
    docRef.current = next;
    setDoc(next);
    edit({ doc: next });
  }

  /** 보내기 — 입력칸 글이 새 차례가 된다. 질문 글자는 넣지 않는다(참조만 — REQ-717 · 729). 그 뒤 올빼미가 이어서 묻는다(nextAi). */
  async function send() {
    composer.current?.blur();
    await nextTick(); // 조합 중이던 마지막 음절 확정(U-493) — 그래서 보내면 키보드가 내려간다(시안 ③)
    const was = focusRef.current;
    const log = serverRef.current?.questions ?? keptLog ?? { rounds: [] }; // 오프라인으로 열었으면 기기 사본 — 답이 질문 참조를 잃지 않게(REQ-754)
    const next = sendTurn(docRef.current, log, was);
    if (next === docRef.current) return; // 공백뿐
    applyDoc(next);
    setEditorKey((k) => k + 1);
    edit({ doc: next });
    stick.current = true;
    setFocus(null);
    focusRef.current = null;
    if (noteId.current !== null) void sync.current?.edit(noteId.current, { focus: null });
    if (serverRef.current === null && route.noteId === null) await save(); // 새 쪽지 — 만들어야 동의 · 남은 몫을 안다(실패는 save가 알린다)
    const v = serverRef.current;
    if (v === null) return;
    const n = nextAi({ rounds: roundsRef.current, consent: v.aiConsent, offline: false, remainingToday: v.aiRemainingToday, quote: quoteRef.current, text: noteText() });
    // 부르지 않는 이유(동의 없음 · 30자 미만 · 상한)는 「질문 받기」 단추와 남은 횟수 줄이 말한다 — 여기서 알림을 더 띄우지 않는다
    if ('step' in n) await runAi(n.step, was);
  }

  /** 고치기 시작 · 끝 — 입력칸 대상을 바꾸고 다시 마운트한다(REQ-730 · 749) */
  function retarget(t: Target) {
    targetRef.current = t;
    setTarget(t);
    if (t !== 'unsent') editOrig.current = typedOf(docRef.current, t, quoteRef.current);
    setInitial((live.current = { doc: docRef.current, quote: quoteRef.current }));
    restoreCaret.current = t === 'unsent' ? null : typedOf(docRef.current, t, quoteRef.current).length; // 고치기 시작이면 포커스 + 커서 글 끝
    setEditorKey((k) => k + 1);
  }

  /** 「완료」 — 비운 차례면 지울지 묻는다(취소면 고치기 전 글로) · 대상은 보통 입력칸으로(포커스는 주지 않는다 — 입력칸이 접힌다) */
  async function finishEdit() {
    composer.current?.blur();
    await nextTick();
    const t = targetRef.current;
    const turn = typeof t === 'number' ? docRef.current.turns[t] : undefined;
    if (typeof t === 'number' && turn !== undefined && javaStrip(turn.text) === '') {
      const answer = turn.round !== null;
      const keep = await new Promise<boolean>((done) =>
        Alert.alert(answer ? '이 답을 지울까요?' : '이 생각을 지울까요?', answer ? '올빼미의 질문은 남아요' : undefined, [
          { text: '취소', style: 'cancel', onPress: () => done(true) },
          { text: '지우기', style: 'destructive', onPress: () => done(false) },
        ]),
      );
      // 창이 떠 있는 사이 「그쪽 불러오기」로 문서가 바뀌었으면 되돌리지 않는다
      if (keep && targetRef.current === t) {
        const back = withTyped(docRef.current, t, editOrig.current);
        applyDoc(back);
        edit({ doc: back });
      }
    }
    retarget('unsent');
  }

  /** 들은 말 → 입력칸 대상 글 끝(옮긴 문장 고치는 중엔 마이크가 없다 — REQ-737). 비제어 칸에 새 글을 넣는 길은 다시 마운트다(듣는 동안 칸이 잠겨 포커스가 없다) */
  function putSpoken(spoken: string) {
    const t = targetRef.current;
    if (t === 'quote') return;
    const before = typedOf(docRef.current, t, quoteRef.current);
    const { text, cut } = appendSpoken(before, spoken, composerMax(docRef.current, t, maxText));
    if (text !== before) {
      const next = withTyped(docRef.current, t, text);
      applyDoc(next);
      setEditorKey((k) => k + 1);
      edit({ doc: next });
      AccessibilityInfo.announceForAccessibility('입력칸에 넣었어요');
    }
    if (cut > 0) setNotice({ message: `글자 수 한도를 넘어 들은 말 끝 ${cut}자는 넣지 못했어요` });
  }

  function askConflict() {
    if (conflictOpen.current) return;
    conflictOpen.current = true;
    unreadTheirs.current = true; // 창이 뜬다 = 서버에 칸보다 새 판이 있다 — 그 판을 읽기 전에 떠나면 지우지 않는다(REQ-401)
    Keyboard.dismiss();
    Alert.alert('다른 기기에서 이 쪽지가 바뀌었어요', CONFLICT_BODY, [
      { text: '둘 다 남기기', isPreferred: true, onPress: () => void resolveConflict('both') },
      { text: '이 기기 것 유지', onPress: () => void resolveConflict('mine') },
      { text: '그쪽 불러오기', onPress: () => void resolveConflict('theirs') },
    ]);
  }

  async function resolveConflict(which: 'theirs' | 'mine' | 'both') {
    const s = sync.current;
    const id = noteId.current;
    if (!s || id === null) {
      conflictOpen.current = false;
      return;
    }
    try {
      const v = await margins.get(id);
      takeServer(v);
      if (which !== 'theirs') {
        const res = await keepConflict(which, v, { mine: () => s.local(id), add: margins.add, keepMine: () => s.keepMine(id, toDoc(v)) });
        conflictOpen.current = false; // 처리 중 이 기기 옛 판 자동저장의 409는 삼켰다(칸은 dirty — 덮기가 함께 올린다) · 덮기가 받은 409는 아래 onOutcome이 다시 연다(REQ-394)
        if (!res.ok) setNotice({ message: res.cause instanceof NetworkError ? res.cause.message : SAVE_FAIL, tone: 'error' }); // 아무것도 덮지 않았다 — 서버 문구(합친 글의 400 등)는 내보내지 않는다
        else {
          onOutcome(res.r);
          if (res.both) setNotice({ message: BOTH_KEPT });
        }
        return;
      }
      const slot = await s.takeTheirs(id, toDoc(v));
      conflictOpen.current = false;
      targetRef.current = 'unsent'; // 고치던 차례가 그쪽 판에 없을 수 있다 — 보통 입력칸으로
      setTarget('unsent');
      applyDoc(chatDoc(slot), slot.title);
      restoreCaret.current = Math.min(caret.current, slot.body.length);
      setEditorKey((k) => k + 1);
    } catch (e) {
      conflictOpen.current = false;
      if (isGone(e)) unreadTheirs.current = false; // 이미 지워졌다 — 지킬 그쪽 판이 없다(칸 판이 serverRef 판과 같으면 떠날 때 DELETE 404가 칸을 지운다 · 다르면 칸이 남는다 — PR 「한계」)
      setNotice({ message: failText(e, '쪽지를 불러오지 못했어요 — 잠시 뒤 다시 해 주세요'), tone: 'error' });
    }
  }

  function runAi(step: Step, f: string | null, consented = false) {
    return aiOnce(async () => {
      if (waiting) return;
      let v = serverRef.current;
      if (!v) {
        // 새 쪽지 — 먼저 만들어야 동의 · 남은 몫을 안다(저장 실패는 save가 알린다)
        const r = await save();
        v = serverRef.current;
        if (!v) {
          if (r?.kind === 'offline') setNotice({ message: AI_OFFLINE, tone: 'error' }); // 첫 저장 알림이 이미 떴어도 누른 데 답한다(REQ-396)
          return;
        }
      }
      if (!v.aiConsent && !consented) {
        pending.current = { step, focus: f };
        Keyboard.dismiss();
        setSheet('consent');
        return;
      }
      const id = v.id;
      setNotice(null);
      setSheet(null);
      setWaiting(step);
      waitingRef.current = true;
      stick.current = true;
      const r = await sendAiStep({
        blur: () => composer.current?.blur(),
        flush: async () => revisionOrThrow(await save()),
        post: (revision) =>
          margins.ai(id, { step, revision, focus: step === 'ASK' ? null : f }).catch((e) => {
            if (e instanceof ApiError && e.status === 409) unreadTheirs.current = true; // 질문 보내기가 받은 판 대조 409 — 충돌 창 없이도 칸보다 새 판이 있다(떠날 때 지우지 않는다 · REQ-402)
            throw e;
          }),
        reload: () => margins.get(id),
        roundsBefore: roundsRef.current,
      });
      setWaiting(null);
      waitingRef.current = false;
      if (gone.current) return; // save()가 띄운 「쪽지를 찾을 수 없어요 + 돌아가기」를 남긴다(그 방문의 앞 저장이 지웠어도 — REQ-399)
      if (r.kind === 'done') {
        roundsRef.current = r.questions.rounds.length;
        const cur = serverRef.current;
        if (cur) {
          const next = { ...cur, aiConsent: true, questions: r.questions, aiUpdatedAt: r.aiUpdatedAt, aiRemainingToday: r.aiRemainingToday };
          serverRef.current = next;
          setNote(next);
        }
        if (step === 'FOLLOW') {
          // 꼬리 질문은 하나를 이미 고른 채로 온다 — 칸에는 focus만(REQ-221 · 설계 §5.7 구현 규칙: 출처와 쓰기를 한 줄에 두지 않는다)
          const first = r.questions.rounds[r.questions.rounds.length - 1]?.questions[0];
          if (first) {
            void sync.current?.edit(id, pickPatch(first));
            setFocus(first.text);
            focusRef.current = first.text;
          }
        }
        stick.current = true;
        haptic(kindOf('questionArrive')); // 질문 도착 Light
      } else if (r.kind === 'consent') {
        setConsent(false);
        pending.current = { step, focus: f };
        setSheet('consent');
      } else if (r.kind === 'retry') {
        setNotice({ message: r.message, tone: 'error', action: { label: '다시 시도', onPress: () => void runAi(step, f, consented) } });
      } else {
        setNotice({ message: r.message, tone: 'error' });
      }
    });
  }

  function setConsent(aiConsent: boolean) {
    const cur = serverRef.current;
    if (!cur) return;
    serverRef.current = { ...cur, aiConsent };
    setNote(serverRef.current);
  }

  async function agree() {
    setConsentBusy(true);
    try {
      const c = await writing.consent(true);
      setConsent(c.aiConsent);
      setSheet(null);
      const next = pending.current;
      pending.current = null;
      if (c.aiConsent && next) void runAi(next.step, next.focus, true); // 누른 단계를 이어서 — 다시 누르게 하지 않는다
    } catch (e) {
      setSheet(null);
      // 시행일 전(11/23)이면 503 — 서버 문구가 날짜를 낸다
      if (e instanceof ApiError && e.status === 503) setNotice({ message: e.message });
      else setNotice({ message: failText(e, '동의를 저장하지 못했어요 — 잠시 뒤 다시 눌러 주세요'), tone: 'error' });
    }
    setConsentBusy(false);
  }

  function pick(q: Question) {
    if (targetRef.current !== 'unsent' || waiting !== null) return; // 고르기는 보통 입력칸일 때만(설계 §5.4)
    const next = togglePick(q, focusRef.current);
    setFocus(next.focus);
    focusRef.current = next.focus;
    const id = noteId.current;
    if (id !== null) void sync.current?.edit(id, next.focus === null ? { focus: null } : pickPatch(q)); // 고른 질문은 기기 칸의 focus에만 — 입력칸 · 차례는 그대로(REQ-221 · 금지 표가 이 본문을 본다)
    haptic(kindOf('questionPick'));
    if (next.focus === null) return;
    focusEnd();
  }

  /** 이어 쓰기(REQ-752) — 다음 틱에 입력칸 끝에 포커스 · 커서. 고르기와 내 차례 누르기가 함께 쓴다. 다시 마운트하지 않는다(REQ-730) · 누른 차례는 기록하지 않는다 */
  function focusEnd() {
    setTimeout(() => {
      const n = docRef.current.unsent.length;
      composer.current?.focus();
      composer.current?.setSelection(n, n);
    }, 0);
  }

  async function exportNote() {
    Keyboard.dismiss();
    await nextTick(); // 조합 중이던 마지막 음절 확정
    const saved = await save();
    // 책 줄 = 서버 스냅샷(책을 지운 쪽지 포함) — 아직 저장 전이면 책 쪽지는 책 줄을 만든다
    const source = serverRef.current?.quoteSource ?? head?.quoteSource ?? head?.bookLine ?? null;
    const r = await Share.share({ message: buildNoteExport({ quote: quoteRef.current, quoteSource: source, text: noteText() }) });
    // ponytail: 내보낸 표시는 지표뿐이라 실패해도 조용히 넘긴다 — onOutcome을 거치지 않는다
    const id = noteId.current;
    if (shouldMarkExported(r) && id !== null && (saved?.kind === 'saved' || saved?.kind === 'mismatch'))
      void sync.current?.flush(id, { exported: true }).then((o) => {
        if (o.kind === 'conflict') unreadTheirs.current = true; // 내보낸 표시 저장이 받은 409 — 알리지 않지만 칸보다 새 판이 있다(떠날 때 지우지 않는다 · REQ-402)
      });
  }

  /** 마이크 키 — 칸을 먼저 놓는다: 하드웨어 키보드(iPad · 블루투스)면 키보드 사건 없이 칸에 커서가 있을 수 있다. 조합 중이던 음절은 한 틱 뒤 확정(exportNote와 같다) */
  async function startDictation() {
    Keyboard.dismiss();
    await nextTick();
    await dict.start();
  }

  const noteAll = joinText(doc);
  const canExport = canSaveMargin({ quote: quoteText, thought: noteAll });
  const exportOff = !canExport || locked; // 듣는 동안 내보내기 꺼짐(REQ-509)
  const headerRight = () => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="내보내기"
      accessibilityState={{ disabled: exportOff }}
      disabled={exportOff}
      onPress={() => void exportNote()}
      style={({ pressed }) => [{ minHeight: layout.hit, minWidth: layout.hit, paddingHorizontal: space[2], justifyContent: 'center' }, (pressed || exportOff) && { opacity: pressed ? 0.7 : 0.4 }]}
    >
      <Txt v="key">내보내기</Txt>
    </Pressable>
  );

  const log = note?.questions ?? keptLog ?? { rounds: [] }; // 오프라인으로 열었으면 기기 사본(REQ-754)
  const rounds = log.rounds.length;
  const items = chatItems(doc, log.rounds);
  const editing = target !== 'unsent';

  // 끝으로 — 항목이 늘거나 · 기다림이 바뀌거나 · 키보드가 오를 때(고치는 중엔 목록이 숨어 있어 움직이지 않는다)
  useEffect(() => {
    if (editing) return;
    requestAnimationFrame(() => list.current?.scrollToEnd({ animated: true }));
  }, [items.length, waiting, keyboard]); // editing은 넣지 않는다 — 고치기를 마쳐도 보던 자리에 남는다

  if (!head) {
    return (
      <Screen stacked>
        <Stack.Screen options={{ title: '' }} />
        {loadError ? (
          <Notice
            tone="error"
            message={loadError.notFound && route.noteId !== null ? '쪽지를 찾을 수 없어요' : loadError.message}
            action={loadError.notFound ? { label: '돌아가기', onPress: () => router.back() } : { label: '다시 불러오기', onPress: () => void load() }}
          />
        ) : (
          <View style={{ flexDirection: 'row', gap: space[2], alignItems: 'center' }}>
            <ActivityIndicator color={color.ink} />
            <Txt v="aux" style={{ color: color.text2 }}>
              불러오는 중이에요
            </Txt>
          </View>
        )}
      </Screen>
    );
  }

  // 건 블로그 문장 박스는 B1부터. offline = 기기 칸으로 연 기존 쪽지(서버 판이 오면 note가 선다 — REQ-393).
  // remainingToday: 새 쪽지는 첫 저장 전이라 남은 몫을 모른다 — 모름은 막지 않는다(서버가 하루 상한을 다시 본다)
  // consent: 동의는 사용자 단위 — 새 쪽지는 재료 응답의 동의(MaterialsView.aiConsent) · 책 없으면 동의 응답으로 안다 · 아직 안 왔으면 약속하지 않는 쪽(false)
  const aiArgs = {
    rounds,
    consent: note?.aiConsent ?? userConsent ?? false,
    offline: route.noteId !== null && note === null,
    remainingToday: note?.aiRemainingToday ?? Number.POSITIVE_INFINITY,
    quote: quoteText,
    text: noteAll,
  };
  const typed = typedOf(doc, target, quoteText);
  const ask = askButton(doc, log.rounds, { ...aiArgs, typed });
  const left = note ? noticeFor({ rounds, remainingToday: note.aiRemainingToday }) : null;
  const { title, placeholder: firstPlaceholder } = noteHead({ bookTitle: head.bookTitle, field: head.field });
  const hit = hitOf(log, doc, focus);
  const lastOwl = rounds > 0 ? owlView(log, rounds - 1, doc, focus) : null;
  const placeholder =
    target === 'quote'
      ? '밑줄 그은 문장을 옮겨 보세요'
      : editing
        ? ''
        : doc.turns.length === 0 && rounds === 0
          ? firstPlaceholder
          : lastOwl?.choices
            ? '질문을 고르거나 생각을 이어 써요'
            : focus !== null
              ? '질문에 답하거나 생각을 이어 써요'
              : '생각을 이어 써요';
  const hint = toolHint({ ...aiArgs, editing });
  const askNow = () => {
    // 마지막 내 차례가 질문 참조를 가졌으면 그 질문으로 이어 묻는다(FOLLOW focus — 보내기의 자동 호출과 같다). 글자는 서버에만 간다
    const last = doc.turns[doc.turns.length - 1];
    const f = last && last.round !== null && last.question !== null ? (log.rounds[last.round]?.questions[last.question]?.text ?? null) : null;
    void runAi(rounds === 0 ? 'ASK' : 'FOLLOW', f);
  };

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: color.bg }}>
      <Stack.Screen options={{ title, headerRight }} />
      {/* KAV는 화면 y=0에서 시작한다(머리가 투명이라 위로 깔린다) — 오프셋 0이 키보드 틈 0이다(U-55 · U-61) */}
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={0} style={{ flex: 1 }}>
        {/* 대화 목록 — 고치는 중엔 숨긴다(마운트 유지 · 스크롤 자리를 지킨다 — REQ-749). 듣는 동안은 누름 · VoiceOver 0(REQ-509) */}
        <ScrollView
          ref={list}
          pointerEvents={locked ? 'none' : 'auto'}
          accessibilityElementsHidden={locked}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onContentSizeChange={() => {
            if (!stick.current) return;
            stick.current = false;
            list.current?.scrollToEnd({ animated: false });
          }}
          style={{ flex: 1, display: editing ? 'none' : 'flex' }}
          contentContainerStyle={[readColumn, { paddingHorizontal: layout.gutter, paddingTop: headerHeight + space[3], paddingBottom: space[4], gap: 18 }]}
        >
          {head.field ? (
            <QuoteBlock quote={quoteText} source={head.bookTitle === null ? head.quoteSource : null} disabled={waiting !== null} onPress={() => retarget('quote')} />
          ) : null}
          {doc.turns.length === 0 ? (
            <Txt v="foot" style={{ color: color.text2 }}>
              여백은 나만 봐요
            </Txt>
          ) : null}
          {items.map((it) =>
            it.kind === 'turn' ? (
              <MineTurn
                key={`t${it.index}`}
                label={it.label}
                text={doc.turns[it.index].text}
                hit={hit?.turn === it.index ? hit : null}
                disabled={waiting !== null}
                onPress={focusEnd}
                onEdit={() => retarget(it.index)}
              />
            ) : (
              <OwlTurn
                key={`o${it.round}`}
                view={owlView(log, it.round, doc, focus)}
                focus={focus}
                about={aboutOf(log, it.round, doc, focus)}
                materials={it.round === rounds - 1 && log.rounds[it.round].step === 'ASK' ? materials : null}
                busy={waiting !== null}
                onPick={pick}
              />
            ),
          )}
          {waiting !== null ? <Thinking /> : null}
        </ScrollView>
        {/* 아래 — 알림 줄 · 남은 횟수 · 질문 받기 · 입력칸. KeyboardAvoidingView 안 보통 View(REQ-136) */}
        <View style={[readColumn, { paddingHorizontal: layout.gutter, paddingTop: space[2], paddingBottom: space[2], gap: space[2] }, editing && { flex: 1, paddingTop: headerHeight + space[2] }]}>
          {notice ? <Notice message={notice.message} tone={notice.tone} action={locked ? undefined : notice.action} /> : null}
          {left && !editing ? (
            <View style={{ borderTopWidth: 0.5, borderTopColor: color.line, paddingTop: space[2] }}>
              <Txt v="foot" style={{ color: color.text2 }}>
                {left}
              </Txt>
            </View>
          ) : null}
          {ask && !editing && !locked ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
              <Txt v="foot" style={{ color: color.text2, flex: 1 }}>
                {ask.hint ?? ''}
              </Txt>
              <Button kind="outline" label={ask.label} disabled={!ask.enabled} busy={waiting !== null} onPress={askNow} />
            </View>
          ) : null}
          <Composer
            key={editorKey}
            inputRef={composer}
            initial={typedOf(initial.doc, target, initial.quote)}
            typed={typed}
            placeholder={placeholder}
            maxLength={target === 'quote' ? 200 : composerMax(doc, target, maxText)}
            editing={editHead(doc, log.rounds, target, editOrig.current)}
            cameraHint={target === 'quote' && quoteText.trim() === ''}
            hint={hint}
            locked={locked}
            sendOn={canSend({ typed, waiting: waiting !== null, target })}
            mic={dict.ready && canDictate(target)}
            micOff={waiting !== null}
            listen={{ busy: dict.state !== 'listening', live: dict.live, onStop: dict.stop }}
            onType={(t) => live.current === initial && onType(t)}
            onSend={() => void send()}
            onDone={() => void finishEdit()}
            onMic={() => void startDictation()}
            onCaret={(end) => {
              caret.current = end;
            }}
            onFocused={() => setNotice(null)}
          />
        </View>
      </KeyboardAvoidingView>

      <ConsentSheet
        open={sheet === 'consent'}
        busy={consentBusy}
        onAgree={() => void agree()}
        onLater={() => {
          pending.current = null;
          setSheet(null);
        }}
        onPrivacy={() => void openUrl('https://booktimer.app/privacy')}
      />
    </SafeAreaView>
  );
}
