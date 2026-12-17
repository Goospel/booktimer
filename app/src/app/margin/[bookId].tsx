// 쪽지 화면(책생글 「여백 + 블로그」 A1 — 설계 §5.1 · §5.5 · F1 사양 §4.4 · 그림 F-MARGIN-NOTE-*). 라우트 `margin/<책 id | none>?note=<id>`.
// 틀은 v1 글쓰기 화면 그대로: 머리 → 질문 띠 → (알림) → 본문(옮긴 문장 칸 · C2 띠 · 내 생각) → 아래 막대. 바깥 ScrollView는 없다(1b 실측).
// 원고 모드(언어 3.4 · 대안 b): 키보드가 오르면 한 번 「쓰는 모드」 — 쓰는 띠 68 · 옮긴 문장 접힌 줄 · AI 키 보조. 배치는 lib/writeMode가 정한다.
// 저장은 자동이다(1.5초 · 판 대조 · 기기 칸 `margin:` — J80) — [남기기]가 없다. 쪽지 행은 첫 저장 때 생긴다(J6). 그 전 글은 새 쪽지 칸에 있다.
// 입력은 비제어다(한글 조합 보호 — value를 넘기지 않는다). AI는 질문만 한다 — 질문은 띠와 시트에만 있고 생각 칸으로 옮기는 길이 없다(REQ-221).
// 들어올 때 키보드를 올리지 않는다 · 시트는 누른 뒤에만 뜬다(진입 직후 덮는 것 0 — C2 띠도 흐름 안).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  type KeyboardEvent,
  LayoutAnimation,
  type LayoutChangeEvent,
  Linking,
  Pressable,
  Share,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError, failText, library, margins, NetworkError, session, writing } from '../../api/client';
import type { MarginView, MaterialsView, Question, Step } from '../../api/types';
import { ConsentSheet } from '../../components/ConsentSheet';
import { QuestionBand } from '../../components/QuestionBand';
import { QuestionSheet } from '../../components/QuestionSheet';
import { QuoteOnlyBand } from '../../components/QuoteOnlyBand';
import { Button, Notice, readColumn, Screen, Swap, Txt, useBold, useStacked } from '../../components/ui';
import { AI_OFFLINE, aiButton, ROUNDS_MAX, sendAiStep, singleFlight } from '../../lib/aiStep';
import { appendSpoken, FAILURE_NOTICE, speechHints } from '../../lib/dictation';
import {
  adoptNewNote,
  AUTOSAVE_MS,
  draftSync,
  isGone,
  newNoteKey,
  type NewNoteSlot,
  revisionOrThrow,
  type SaveOutcome,
  shouldDiscard,
  startNewNote,
  type SyncDoc,
} from '../../lib/draftSync';
import { bookSourceLine, buildNoteExport, creditOn, shouldMarkExported, withCredit } from '../../lib/exportText';
import {
  cachedBook,
  cachedHead,
  canSaveMargin,
  hasQuoteField,
  keepConflict,
  keptBody,
  leaveAction,
  noteEditBody,
  noteHead,
  noteMaxLength,
  noteRoute,
  pendingLeave,
  readNote,
  runLeave,
  savedNotice,
  staleEmpty,
} from '../../lib/marginSave';
import { animateTo, useReduced } from '../../lib/animate';
import { haptic, kindOf } from '../../lib/haptics';
import { measureStore } from '../../lib/measureSync';
import { SWAP, transitionFor } from '../../lib/motion';
import { openUrl } from '../../lib/openUrl';
import { againArgs, bandHint, pickPatch, waitingText } from '../../lib/questions';
import { quoteOnlyBand } from '../../lib/quoteOnlyBand';
import { maybeAskReview, noteMade } from '../../lib/reviewAsk';
import { useDictation } from '../../lib/useDictation';
import { quoteLineLabel, type WriteFocus, writeMode } from '../../lib/writeMode';
import { color, layout, space, stageStyle } from '../../theme/tokens';

type NoticeState = { message: string; tone?: 'info' | 'error'; action?: { label: string; onPress: () => void } } | null;
type Sync = ReturnType<typeof draftSync>;
/** 머리 · 옮긴 문장 칸 · 내보내기 책 줄 — 새 쪽지는 첫 저장 전까지 서버 쪽지(note)가 없다. */
type Head = { bookTitle: string | null; bookLine: string | null; quoteSource: string | null; field: boolean };

const OFFLINE_SAVE = '인터넷에 연결되지 않았어요 — 쓴 쪽지는 이 기기에 남아 있고, 연결되면 저장해요';
const MISMATCH = '서버에 저장된 쪽지가 이 기기 것과 달라요 — 이 기기 것은 지우지 않았어요';
const SAVE_FAIL = '쪽지를 저장하지 못했어요 — 잠시 뒤 다시 해 주세요';
const OFFLINE_OPEN = '인터넷에 연결되지 않아 이 기기에 남은 쪽지를 열었어요 — 다른 기기에서 고친 내용은 연결된 뒤에 보여요';
const CONFLICT_BODY = '둘 다 남기면 그쪽 것은 새 쪽지로 남아요 — 한쪽만 고르면 다른 쪽 내용은 사라져요';
const BOTH_KEPT = '다른 기기에서 고친 것은 새 쪽지로 남겼어요';
const GONE: NonNullable<NoticeState> = { message: '쪽지를 찾을 수 없어요', tone: 'error', action: { label: '돌아가기', onPress: () => router.back() } };
const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));
/** 칸(draftSync)은 제목 · 본문 꼴이다 — 쪽지는 title = 옮긴 문장 · body = 생각으로 넣는다. */
const toDoc = (v: MarginView): SyncDoc => ({ id: v.id, title: v.quote ?? '', body: v.text, revision: v.revision });

export default function MarginNote() {
  const params = useLocalSearchParams<{ bookId: string; note?: string }>();
  const [route] = useState(() => noteRoute(params)); // 첫 저장 뒤에도 라우트를 바꾸지 않는다(다시 읽지 않게)
  const headerHeight = useHeaderHeight(); // 유리 머리(headerTransparent) — 상태바 포함 높이
  const stacked = useStacked();
  const [note, setNote] = useState<MarginView | null>(null); // 서버 쪽 사실(질문 기록 · 남은 몫 · 동의) — 글은 편집기가 쥔다
  const [head, setHead] = useState<Head | null>(null);
  const [materials, setMaterials] = useState<{ included: number; excluded: number } | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; notFound: boolean } | null>(null);
  const [initial, setInitial] = useState({ quote: '', text: '' });
  const [maxText, setMaxText] = useState(noteMaxLength(''));
  const [editorKey, setEditorKey] = useState(0);
  const [quoteText, setQuoteText] = useState('');
  const [thoughtText, setThoughtText] = useState('');
  const [focus, setFocus] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<Step | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [sheet, setSheet] = useState<'questions' | 'consent' | null>(null);
  const [consentBusy, setConsentBusy] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [field, setField] = useState<WriteFocus>(null); // 포커스 칸 — 쓰는 모드 규칙 ①(키보드가 내려가면 writeMode가 읽지 않는다)
  const [lift, setLift] = useState(78); // 판 0의 원고 끌어올림(띠가 잰다 — 큰 글자에서 캡션과 겹치지 않게)
  const bold = useBold();

  const sync = useRef<Sync | null>(null);
  const userIdRef = useRef(0);
  const noteId = useRef<number | null>(route.noteId);
  const serverRef = useRef<MarginView | null>(null);
  const fieldRef = useRef(false);
  const loadedQuote = useRef<string | null>(null);
  const quoteRef = useRef('');
  const textRef = useRef('');
  const focusRef = useRef<string | null>(null);
  const roundsRef = useRef(0);
  const caret = useRef(0);
  const restoreCaret = useRef<number | null>(null);
  const kbUp = useRef(false); // 키보드 보임(곡선을 보임이 바뀔 때만 걸려고)
  const quoteInput = useRef<TextInputInstance>(null);
  const textInput = useRef<TextInputInstance>(null);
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
  const heardMax = 44 * Math.min(useWindowDimensions().fontScale, 2); // 「들은 말」 두 줄(aux 15/22 · 큰 글자 상한 2)
  const [heardLines, setHeardLines] = useState(0);

  function applyText(t: { quote: string; text: string }) {
    quoteRef.current = t.quote;
    textRef.current = t.text;
    setQuoteText(t.quote);
    setThoughtText(t.text);
    setInitial(t);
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
            noteEditBody({ field: fieldRef.current, quote: b.title, text: b.body, revision: b.revision, loadedQuote: loadedQuote.current, exported: b.exported }),
          );
          if (serverRef.current === null) {
            takeServer(v); // 기기 칸으로 연 쪽지가 처음 서버에 닿았다 — 질문 기록 · 동의 · 남은 몫을 켜고 오프라인 열기 알림을 걷는다(REQ-393)
          } else {
            serverRef.current = v; // 그 뒤 PUT은 판 · 옮긴 문장만 — 질문 응답과 엇갈려 기록이 줄지 않게(설계 §5.3)
            loadedQuote.current = v.quote;
          }
          // 서버는 생각 앞뒤 공백을 Java strip으로 걷는다(Story.edit) — 그 차이만이면 보낸 글을 그대로 둬 「서버와 달라요」를 띄우지 않는다
          return { ...toDoc(v), body: keptBody(b.body, v.text) };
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
        const h = v
          ? { bookTitle: v.bookTitle, bookLine: null, quoteSource: v.quoteSource, field: hasQuoteField(v) }
          : { ...cachedHead({ bookId: route.bookId, book, quote: slot.title }), quoteSource: null };
        fieldRef.current = h.field;
        if (v) takeServer(v);
        setHead(h);
        setFocus(slot.focus);
        focusRef.current = slot.focus;
        setMaxText(noteMaxLength(v?.text ?? slot.body));
        applyText({ quote: slot.title, text: slot.body });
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
        fieldRef.current = false; // 책 없는 새 쪽지 — 옮긴 문장 칸이 없다(J84)
        setHead({ bookTitle: null, bookLine: null, quoteSource: null, field: false });
      }
    } catch (e) {
      setLoadError({ message: e instanceof Error ? e.message : String(e), notFound: e instanceof ApiError && e.status === 404 });
    }
  }, [route]); // save는 ref만 읽는다

  useEffect(() => {
    void load();
  }, [load]);

  // 키보드가 쓰는 모드를 바꾼다(「키보드 내리기」 · 쓰는 띠 · 접힌 줄 · AI 키 재료) — 그 커밋은 키보드 곡선 하나로 움직인다(KAV와 같은 설정 · 계획 D9 · REQ-474).
  // 생기고 빠지는 것([키보드 내리기] · 띠 글 겹)은 같은 곡선의 opacity로
  useEffect(() => {
    const curve = (e: KeyboardEvent) => {
      if (!e.duration) return;
      const type = LayoutAnimation.Types[e.easing as keyof typeof LayoutAnimation.Types] ?? 'keyboard';
      LayoutAnimation.configureNext({ duration: e.duration, update: { duration: e.duration, type }, create: { type, property: 'opacity' }, delete: { type, property: 'opacity' } });
    };
    const on = (up: boolean) => (e: KeyboardEvent) => {
      if (up !== kbUp.current) curve(e); // 칸만 옮길 때 다시 오는 keyboardWillShow는 곡선을 걸지 않는다 — 남은 설정이 다음 접힘 커밋에 실리지 않게(KAV와 같은 조건)
      kbUp.current = up;
      setKeyboard(up);
      if (!up) setField(null); // 남은 칸 값이 다음에 포커스 받는 칸을 숨기지 않게(VoiceOver처럼 누름이 없는 길)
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
      const empty = shouldDiscard({ title: quoteRef.current, body: textRef.current, rounds: roundsRef.current });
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
      if (!(empty && !waitingRef.current) && edited.current && !gone.current) {
        savedNotice.mark(); // 버린 글을 남겼다고 하지 않는다(REQ-399)
        void maybeAskReview(0); // 쪽지를 남기고 나올 때(1.4.0 REQ-14) — 쓰는 도중엔 띄우지 않는다
      }
    };
  }, []);

  // 「그쪽 불러오기」로 다시 마운트한 뒤 쓰던 자리로
  useEffect(() => {
    const c = restoreCaret.current;
    if (c === null) return;
    restoreCaret.current = null;
    requestAnimationFrame(() => {
      setField('thought'); // pick과 같은 까닭(REQ-474)
      textInput.current?.focus();
      textInput.current?.setSelection(c, c);
    });
  }, [editorKey]);

  // ── 새 쪽지 칸(J80 · J99 ③) — 첫 글자부터 기기에 둔다. 칸 쓰기는 한 줄로 세운다(칸이 둘 생기지 않게) ──
  const newSlot = (): NewNoteSlot & { focus: string | null } => ({
    bookId: route.bookId,
    quote: fieldRef.current && quoteRef.current.trim() !== '' ? quoteRef.current : null,
    text: textRef.current,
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
      const sent = { quote: quoteRef.current, text: textRef.current };
      let v: MarginView;
      try {
        v = await margins.add({ bookId: route.bookId, quote: newSlot().quote, text: sent.text });
      } catch (e) {
        if (e instanceof NetworkError) return { kind: 'offline' };
        return { kind: 'error', message: failText(e, SAVE_FAIL), cause: e };
      }
      void noteMade(); // 새 쪽지가 생긴 순간만 센다(1.4.0 리뷰 요청 — REQ-14)
      await newSlotChain.current;
      // adopt를 기다리기 전에 넘긴다 — 그사이 편집은 큐에서 일찍 빠지고(새 쪽지 칸을 되살리지 않는다) 아래 「더 쓴 것」 대조가 id 칸에 얹는다(A1 리뷰 6)
      const lid = localId.current;
      localId.current = null;
      noteId.current = v.id;
      if (lid !== null) await adoptNewNote(AsyncStorage, userIdRef.current, lid, v.id);
      const s = sync.current!;
      await s.takeTheirs(v.id, toDoc(v)); // 칸 = 서버 글(새 쪽지 칸의 띠 질문은 남는다)
      takeServer(v);
      if (quoteRef.current !== sent.quote || textRef.current !== sent.text) {
        // 만드는 동안 더 쓴 것 — 그 쪽지 칸에 얹고 다음 저장에 보낸다
        await s.edit(v.id, { title: quoteRef.current, body: textRef.current });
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
    if (shouldDiscard({ title: quoteRef.current, body: textRef.current, rounds: roundsRef.current })) return null;
    const id = noteId.current;
    // 새 쪽지 · 만드는 중(noteId는 섰지만 id 칸을 옮기는 중)이면 그 약속을 기다린 뒤 「만드는 동안 더 쓴 것」을 flush한다 —
    // 없는 id 칸 flush의 거짓 「저장하지 못했어요」(재리뷰 B)와 AI가 그 PUT보다 먼저 옛 판으로 나가는 것(3차 1 · v1 REQ-36)을 함께 막는다.
    // 만드는 동안 다 지웠으면 flush하지 않는다 — 빈 PUT은 서버 400 오류 알림이 된다. 떠날 때 runLeave가 지운다(4차)
    const r =
      id === null || creating.current
        ? await createFirst().then((c) =>
            (c.kind === 'saved' && noteId.current !== null && !shouldDiscard({ title: quoteRef.current, body: textRef.current, rounds: roundsRef.current })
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

  function edit(patch: { quote: string } | { text: string }) {
    edited.current = true;
    const id = noteId.current;
    if (id === null) queueNewSlot();
    else void sync.current?.edit(id, 'quote' in patch ? { title: patch.quote } : { body: patch.text }); // 기기 칸에는 즉시
    scheduleSave(); // 서버에는 1.5초 뒤
  }

  /** 들은 말을 생각 끝에 — 비제어 칸에 새 글을 넣는 길은 「그쪽 불러오기」와 같다(듣는 동안 칸이 잠겨 포커스가 없다 · restoreCaret을 두지 않아 키보드를 올리지 않는다). */
  function putSpoken(spoken: string) {
    const { text, cut } = appendSpoken(textRef.current, spoken, maxText);
    if (text !== textRef.current) {
      applyText({ quote: quoteRef.current, text });
      setEditorKey((k) => k + 1);
      edit({ text });
      AccessibilityInfo.announceForAccessibility('내 생각에 넣었어요');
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
      applyText({ quote: slot.title, text: slot.body });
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
      const r = await sendAiStep({
        blur: () => {
          quoteInput.current?.blur();
          textInput.current?.blur();
        },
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
        haptic(kindOf('questionArrive')); // 질문 도착 Light — 시트가 스스로 열리는 길(디텐트 selection은 손으로만 — Sheet)
        setSheet('questions'); // 누른 뒤의 결과라 진입 직후 덮기가 아니다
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
    setFocus(q.text);
    focusRef.current = q.text;
    const id = noteId.current;
    if (id !== null) void sync.current?.edit(id, pickPatch(q)); // 띠의 질문은 기기 칸에만 — 생각 칸은 그대로(REQ-221 · 금지 표가 이 본문을 본다)
    setSheet(null);
    // 시트가 내려간 뒤 생각 칸 끝에 커서
    setTimeout(() => {
      const n = textRef.current.length;
      setField('thought'); // onFocus보다 keyboardWillShow가 먼저 와도 키보드 커밋이 접힌 줄로 한 번에 그려지게(REQ-474)
      textInput.current?.focus();
      textInput.current?.setSelection(n, n);
    }, 350);
  }

  async function exportNote() {
    Keyboard.dismiss();
    await nextTick(); // 조합 중이던 마지막 음절 확정
    const saved = await save();
    // 책 줄 = 서버 스냅샷(책을 지운 쪽지 포함) — 아직 저장 전이면 책 쪽지는 책 줄을 만든다
    const source = serverRef.current?.quoteSource ?? head?.quoteSource ?? head?.bookLine ?? null;
    // 출처 줄은 여기서만 붙인다 — 옮겨 담기(marginSave)는 같은 buildNoteExport를 쓰지만 붙이지 않는다(1.4.0 REQ-13)
    const r = await Share.share({ message: withCredit(buildNoteExport({ quote: quoteRef.current, quoteSource: source, text: textRef.current }), await creditOn(AsyncStorage)) });
    // ponytail: 내보낸 표시는 지표뿐이라 실패해도 조용히 넘긴다 — onOutcome을 거치지 않는다
    const id = noteId.current;
    if (shouldMarkExported(r) && id !== null && (saved?.kind === 'saved' || saved?.kind === 'mismatch'))
      void sync.current?.flush(id, { exported: true }).then((o) => {
        if (o.kind === 'conflict') unreadTheirs.current = true; // 내보낸 표시 저장이 받은 409 — 알리지 않지만 칸보다 새 판이 있다(떠날 때 지우지 않는다 · REQ-402)
      });
  }

  /** 마이크 키 — 칸을 먼저 놓는다: 하드웨어 키보드(iPad · 블루투스)면 키보드 사건 없이 칸에 커서가 있는데도 키가 보일 수 있다(키 조건은 keyboard 하나). 조합 중이던 음절은 한 틱 뒤 확정(exportNote와 같다) */
  async function startDictation() {
    Keyboard.dismiss();
    await nextTick();
    await dict.start();
  }

  const canExport = canSaveMargin({ quote: quoteText, thought: thoughtText });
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

  // 쓰는 모드(언어 3.4 규칙 넷) — 배치는 이 값에서만 나온다(글 길이 · 치는 중은 넣지 않는다, REQ-460)
  const rounds = note?.questions.rounds.length ?? 0;
  const mode = writeMode({ keyboard, focus: field, hasQuoteField: !!head?.field, picked: focus !== null, rounds, waiting: waiting !== null });
  const flip = useFlipY(mode.quote, keyboard);
  // 질문 시트가 열린 동안 아래 막대 opacity 0 · 누름 0 — 유리 밑으로 채움 키 면이 비치지 않게(언어 1.7-18 · M3)
  const reduced = useReduced();
  const sheetOver = sheet === 'questions';
  const barOp = useSharedValue(1);
  useEffect(() => {
    animateTo(barOp, sheetOver ? 0 : 1, transitionFor('plate', { reduced, prop: 'opacity' }));
  }, [sheetOver, reduced, barOp]);
  const barStyle = useAnimatedStyle(() => ({ opacity: barOp.value }));
  // 접힌 줄을 누르면 펼친 칸이 그려진 뒤에 포커스를 준다(숨긴 칸에 주지 않는다)
  const quoteNext = useRef(false);
  useEffect(() => {
    if (!quoteNext.current || mode.quote === 'line') return;
    quoteNext.current = false;
    quoteInput.current?.focus();
  });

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

  // 건 블로그 문장 박스는 B1부터. offline = 기기 칸으로 연 기존 쪽지(서버 판이 오면 note가 선다 — REQ-393)
  const aiInput = { rounds, quote: quoteText, thought: thoughtText, boxes: 0, offline: route.noteId !== null && note === null };
  const ai = aiButton(aiInput);
  const again = note ? againArgs(note.questions) : null;
  const { title, placeholder } = noteHead({ bookTitle: head.bookTitle, field: head.field });
  const openQuestions = () => {
    Keyboard.dismiss();
    setSheet('questions');
  };
  // 큰 글자면 AI 키(듣는 동안엔 들은 말)를 아래 줄로 — 키 셋이 폭을 나눠 글이 찌그러지지 않게.
  // width 100%: Swap 겹 안이라 이 줄 폭을 적어 줘야 아래 줄의 flexBasis '100%'가 잡힌다(없으면 AI 키가 글자 폭으로 찌그러졌다 — 12-06 실기기)
  const barRow = { width: '100%', flexDirection: 'row', flexWrap: stacked ? 'wrap' : 'nowrap', alignItems: 'center', gap: space[2] } as const;
  const quoteEmpty = quoteText.trim() === '';
  const openQuote = () => {
    quoteNext.current = true;
    setField('quote');
  };

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: color.bg }}>
      <Stack.Screen options={{ title, headerRight }} />
      {/* KAV는 화면 y=0에서 시작한다(머리가 투명이라 위로 깔린다) — 오프셋 0이 키보드 틈 0이다(U-55 · U-61) */}
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={0} style={{ flex: 1 }}>
        <View pointerEvents={locked ? 'none' : 'auto'} accessibilityElementsHidden={locked} style={{ paddingTop: headerHeight + space[3] }}>
          <QuestionBand
            question={focus}
            hint={bandHint(aiInput)}
            waiting={waitingText(waiting)}
            onPress={rounds > 0 ? openQuestions : undefined}
            pane={mode.pane}
            compact={mode.band === 'compact'}
            onLift={setLift}
          />
        </View>
        <Lifted pane={mode.pane} lift={lift} locked={locked}>
          {notice ? (
            <View style={[readColumn, { paddingHorizontal: layout.gutter, paddingTop: space[3] }]}>
              <Notice message={notice.message} tone={notice.tone} action={notice.action} />
            </View>
          ) : null}
          <View key={editorKey} style={[readColumn, { flex: 1, paddingHorizontal: layout.gutter, paddingTop: space[4] }]}>
            {/* 원고 칸(언어 1.7-22) — 라벨 줄 → 8 → 글. 생각에 포커스가 있는 동안 옮긴 문장은 접힌 줄 — 펼친 칸은 display로만 숨긴다(다시 마운트하면 비제어 입력이 처음 글로 돌아간다 · REQ-462) */}
            {head.field ? (
              <View style={{ display: mode.quote === 'line' ? 'none' : 'flex', gap: space[2] }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
                  <Txt v="foot" w={500} style={{ color: color.text2, flex: 1 }} accessible={false} importantForAccessibility="no">
                    책에서 옮긴 문장
                  </Txt>
                  <Txt v="tick" style={{ color: color.text2 }}>
                    {`${quoteText.length}/200`}
                  </Txt>
                </View>
                {/* 들여 12 + 1 ink 선 · 15/22 · 누름 44 · 최대 3줄 — 넘으면 칸이 스스로 스크롤(F1 §7-9) */}
                <TextInput
                  ref={quoteInput}
                  accessibilityLabel="책에서 옮긴 문장"
                  placeholder="밑줄 그은 문장을 옮겨 보세요"
                  placeholderTextColor={color.text2}
                  maxFontSizeMultiplier={2}
                  maxLength={200}
                  editable={!locked}
                  multiline
                  scrollEnabled
                  textAlignVertical="top"
                  defaultValue={initial.quote}
                  onChangeText={(t) => {
                    quoteRef.current = t;
                    setQuoteText(t);
                    edit({ quote: t });
                  }}
                  onPressIn={() => !keyboard && setField('quote')} // 손가락이 닿는 순간 = 네이티브 포커스 · keyboardWillShow보다 먼저 — 키보드 커밋이 이 칸으로 한 번에 그려진다(REQ-474)
                  onFocus={() => {
                    setNotice(null);
                    setField('quote');
                  }}
                  style={[stageStyle('quote', { bold }), { color: color.ink, padding: 0, minHeight: layout.hit, maxHeight: 88, paddingVertical: 11, paddingLeft: space[3], borderLeftWidth: 1, borderLeftColor: color.ink }]}
                />
                {head.bookTitle === null && head.quoteSource ? (
                  <Txt v="foot" style={{ color: color.text2 }}>
                    {head.quoteSource}
                  </Txt>
                ) : null}
                {quoteEmpty ? (
                  <Txt v="foot" style={{ color: color.text2 }}>
                    카메라로 옮길 땐 밑줄 친 문장만 틀 안에 들어오게 가까이 비춰 주세요
                  </Txt>
                ) : null}
              </View>
            ) : null}
            {/* 접힌 줄 — 누름 44(글 22를 가운데 · 위아래 −11) · 들여 12 + 1 ink 선 · 한 줄 말줄임 · 라벨은 전체 글(REQ-461) */}
            {head.field ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={quoteLineLabel(quoteText)}
                onPress={openQuote}
                style={({ pressed }) => [{ display: mode.quote === 'line' ? 'flex' : 'none', minHeight: layout.hit, marginVertical: -11, justifyContent: 'center' }, pressed && { backgroundColor: color.pressInk }]}
              >
                <View style={{ paddingLeft: space[3], borderLeftWidth: 1, borderLeftColor: color.ink }}>
                  <Txt v="quote" numberOfLines={1} style={quoteEmpty ? { color: color.text2 } : undefined}>
                    {quoteEmpty ? '밑줄 그은 문장을 옮겨 보세요' : quoteText}
                  </Txt>
                </View>
              </Pressable>
            ) : null}
            {quoteOnlyBand(aiInput) ? (
              <View style={{ marginTop: space[4] }}>
                <QuoteOnlyBand busy={waiting !== null} onPress={() => void runAi('ASK', null)} />
              </View>
            ) : null}
            <Animated.View onLayout={flip.onLayout} style={[{ flex: 1, marginTop: head.field ? space[8] : 0, gap: space[2] }, flip.style]}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
                <Txt v="foot" w={500} style={{ color: color.text2, flex: 1 }} accessible={false} importantForAccessibility="no">
                  내 생각
                </Txt>
                <Txt v="foot" style={{ color: color.text2 }}>
                  여백은 나만 봐요
                </Txt>
              </View>
              <TextInput
                ref={textInput}
                accessibilityLabel="내 생각"
                accessibilityHint="여백은 나만 봐요"
                placeholder={placeholder}
                placeholderTextColor={color.text2}
                maxFontSizeMultiplier={2}
                maxLength={maxText}
                editable={!locked}
                multiline
                scrollEnabled
                textAlignVertical="top"
                defaultValue={initial.text}
                onChangeText={(t) => {
                  textRef.current = t;
                  setThoughtText(t);
                  edit({ text: t });
                }}
                onSelectionChange={(e) => {
                  caret.current = e.nativeEvent.selection.end;
                }}
                onPressIn={() => !keyboard && setField('thought')} // 키보드가 오른 뒤엔 누름이 스크롤일 수 있어 onFocus에 맡긴다
                onFocus={() => {
                  setNotice(null);
                  setField('thought');
                }}
                style={[stageStyle('body', { bold }), { color: color.ink, padding: 0, flex: 1 }]}
              />
            </Animated.View>
          </View>
        </Lifted>
        {/* 아래 막대 — KeyboardAvoidingView 안의 보통 View(REQ-136 가드) · 8 + 48 + 8 · bg + 위 hairline. 면은 끝에서 끝, 키 줄은 안쪽 단(REQ-104).
            평상 ↔ 듣는 막대는 두 겹 opacity 교대(Swap still — 시안 S4). 듣는 동안에도 [멈추기]를 받으므로 이 바깥 겹은 잠그지 않는다 */}
        <Animated.View
          pointerEvents={sheetOver ? 'none' : 'auto'}
          accessibilityElementsHidden={sheetOver}
          style={[{ backgroundColor: color.bg, borderTopWidth: 0.5, borderTopColor: color.line, paddingVertical: space[2], marginTop: space[3] }, barStyle]}
        >
          <View style={[readColumn, { paddingHorizontal: layout.gutter }]}>
            <Swap on={locked} dist={SWAP.still}>
              {locked ? (
                <View style={barRow}>
                  <Button kind="outline" full icon="stop.fill" label="멈추기" busy={dict.state !== 'listening'} onPress={dict.stop} />
                  {/* 들은 말 — 15/22 text2 · 최대 두 줄 · 앞을 말줄임(끝말이 보이게 아래에 붙이고 넘친 앞은 위로 자른다 — numberOfLines + head는 iOS에서 이 꼴이 아니다) · [멈추기]와 12 */}
                  <View style={[{ maxHeight: heardMax, overflow: 'hidden', justifyContent: 'flex-end' }, stacked ? { flexBasis: '100%' } : { flex: 1, marginLeft: space[1] }]}>
                    <Txt v="aux" accessible={false} onTextLayout={(e) => setHeardLines(e.nativeEvent.lines.length)} style={{ color: color.text2 }}>
                      {dict.live || '듣는 중이에요 — 멈추면 내 생각 끝에 붙여요'}
                    </Txt>
                    {heardLines > 2 ? (
                      <Txt v="aux" accessible={false} style={{ position: 'absolute', left: 0, top: 0, paddingRight: 3, backgroundColor: color.bg, color: color.text2 }}>
                        …
                      </Txt>
                    ) : null}
                  </View>
                </View>
              ) : (
                <View style={barRow}>
                  {keyboard ? <Button kind="outline" full tight label="키보드 내리기" onPress={() => Keyboard.dismiss()} /> : null}
                  {!keyboard && dict.ready ? (
                    <Button kind="outline" full iconOnly icon="mic" label="말로 쓰기" disabled={waiting !== null} accessibilityHint="누르고 말하면 내 생각 끝에 붙여요" onPress={() => void startDictation()} />
                  ) : null}
                  {rounds > 0 ? (
                    <View style={{ flex: 1 }}>
                      <Button kind="outline" full label="질문 보기" onPress={openQuestions} />
                    </View>
                  ) : null}
                  <View style={stacked ? { flexBasis: '100%' } : { flex: rounds > 0 ? 1.3 : 1 }}>
                    <Button
                      kind={mode.aiKey}
                      full
                      label={ai.label}
                      disabled={ai.disabled}
                      busy={waiting !== null}
                      accessibilityHint={
                        aiInput.offline ? '인터넷에 연결된 뒤 쪽지를 다시 열면 켜져요' : ai.step === 'FOLLOW' && ai.disabled && rounds < ROUNDS_MAX ? '내 생각을 한두 문장 쓰면 켜져요' : undefined
                      }
                      onPress={() => void runAi(ai.step, focus)}
                    />
                  </View>
                </View>
              )}
            </Swap>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>

      {note ? (
        <QuestionSheet
          open={sheet === 'questions'}
          onClose={() => setSheet(null)}
          log={note.questions}
          focus={focus}
          remainingToday={note.aiRemainingToday}
          materials={materials}
          busy={waiting !== null}
          onPick={pick}
          onAgain={() => again && void runAi(again.step, again.focus)}
        />
      ) : null}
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

/** 판 0이면 원고 묶음(알림 + 원고)을 안내 캡션 아래 16으로 끌어올린다(언어 3.4 원고 이동 — 레이아웃 자리는 그대로 · 아래로 늘여 생각 칸 아래끝은 막대 위 12).
 *  판이 켜지고 꺼질 때만 판 스프링 — 잰 거리만 바뀌면(큰 글자) 바로. 처음 값은 마운트 때의 판이라 다시 연 쪽지가 열리며 움직이지 않는다 */
function Lifted({ pane, lift, locked, children }: { pane: boolean; lift: number; locked: boolean; children: ReactNode }) {
  const reduced = useReduced();
  const to = pane ? 0 : -lift;
  const y = useSharedValue(to);
  const was = useRef(pane);
  useLayoutEffect(() => {
    if (was.current !== pane) animateTo(y, to, transitionFor('plate', { reduced, prop: 'transform' }));
    else y.value = to;
    was.current = pane;
  }, [pane, to, reduced, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  // 듣는 동안(locked) 알림 · 원고 · C2 띠 · 접힌 줄은 모양 그대로 누름 · VoiceOver 0(REQ-509)
  return (
    <Animated.View pointerEvents={locked ? 'none' : 'auto'} accessibilityElementsHidden={locked} style={[{ flex: 1, marginBottom: pane ? 0 : -lift }, style]}>
      {children}
    </Animated.View>
  );
}

/** 키보드가 그대로인 커밋에서 trigger가 바뀌면(옮긴 문장 ↔ 생각 포커스 48) onLayout 앞뒤 y 차를 translateY로 받아 판 스프링으로 0까지(FLIP — transform만, REQ-434).
 *  키보드가 함께 바뀐 커밋은 LayoutAnimation(키보드 곡선)이 맡는다 — 여기서는 돌지 않는다(계획 U6 · REQ-474) */
function useFlipY(trigger: string, keyboard: boolean) {
  const reduced = useReduced();
  const y = useSharedValue(0);
  const last = useRef<number | null>(null);
  const prev = useRef({ trigger, keyboard });
  const armed = useRef(false);
  if (prev.current.trigger !== trigger || prev.current.keyboard !== keyboard) {
    armed.current = prev.current.keyboard === keyboard;
    prev.current = { trigger, keyboard };
  }
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const onLayout = (e: LayoutChangeEvent) => {
    const at = e.nativeEvent.layout.y;
    if (armed.current && last.current !== null && last.current !== at) {
      y.value = last.current - at;
      animateTo(y, 0, transitionFor('plate', { reduced, prop: 'transform' }));
    }
    armed.current = false;
    last.current = at;
  };
  return { style, onLayout };
}
