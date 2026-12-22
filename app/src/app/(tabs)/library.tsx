// 서재(언어 3.5 · 2절 — 확정 시안 G-shelf). 독서 서재 책만 세 단(읽는 중 → 다 읽음 → 읽고 싶어요) — 가로 선반 · 읽는 중 표지 XL · 그 밖 L.
// 책이 있는 서재의 주 동작은 「책 열기」라 채움 키가 없다 — 빈 서재에서만 「제목으로 찾기」가 채움 키(REQ-450 · §8-4).
// 맨 아래 「책 없는 여백」(책생글 A1 — J75 · C9 · F1 §4.2-4) — 0개면 단째 숨김. 빈 서재에도 단다(새 계정이 책 없이 쓴 쪽지 — U-148).
// 맨 위(「서재」 바로 아래) 하루 목표 줄 · 목표 시트(책생글 A2 — J66 · F1 §4.2-2 · §4.2-5) — 빈 서재에도 둔다(D6). 시트는 줄을 눌러야 열린다.
// 목표 · 연속은 측정 가게를 구독해 보이는 대시보드로 그린다(새 요청 0 — 홈 박스와 같은 값).
import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { failText, library, margins, reading } from '../../api/client';
import type { MarginSummary, MyBookSummary, ShelfStatus } from '../../api/types';
import { Cover } from '../../components/Cover';
import { StreakBars } from '../../components/gauge/StreakBars';
import { GoalDial } from '../../components/GoalDial';
import { Icon } from '../../components/Icon';
import { confirmRemoveNote, NoteRow } from '../../components/NoteRow';
import { Sheet } from '../../components/Sheet';
import { TabScreen } from '../../components/TabScreen';
import { Button, Notice, RowGroup, SectionLabel, Txt, useStacked } from '../../components/ui';
import { useCoverTone } from '../../lib/coverTone';
import { goalChoices, goalLinePieces, libraryGoalLine, progressOf, streakBars } from '../../lib/goalProgress';
import { booklessSection, noteHref, pendingLeave, savedNotice } from '../../lib/marginSave';
import { confirmedOf, loadDashboard, measureStore } from '../../lib/measureSync';
import { bookHref, bookMeta, metaChunks, SECTIONS, shelfSections } from '../../lib/shelf';
import { effectiveDashboard } from '../../lib/visibleDashboard';
import { color, cover, layout, radius, space, type } from '../../theme/tokens';

const gutter = { paddingHorizontal: layout.gutter };
const tnum = { color: color.text2, fontVariant: ['tabular-nums' as const] };

export default function Library() {
  const [books, setBooks] = useState<MyBookSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bookless, setBookless] = useState<MarginSummary[]>([]);
  const stacked = useStacked();
  const snap = useSyncExternalStore(measureStore.subscribe, measureStore.get);
  const now = Date.now(); // shortcut: 보이는 순간의 날로 굴린 값 — 서재에 머문 채 자정을 넘기면 다음 렌더(포커스 · 가게 변화)까지 앞날 글이다
  const dash = snap?.base ? effectiveDashboard(snap.base, snap.ledger, now, confirmedOf(snap)).d : null;
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalKey, setGoalKey] = useState(0); // 열 때마다 다이얼을 지금 목표 칸에서 새로 시작한다
  const pick = useRef<number | null>(null); // 다이얼에서 고르고 아직 확정하지 않은 값
  const [goalError, setGoalError] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null); // 맥락 메뉴 상태 바꾸기 실패

  const load = useCallback(async () => {
    // 책 없는 쪽지는 따로 읽는다 — 실패해도 서재가 막히지 않는다(못 읽으면 단을 숨긴다). 방금 떠난 쪽지의 저장은 상한까지 기다린다
    void pendingLeave.wait().then(() => margins.bookless()).then(setBookless, () => setBookless([]));
    try {
      const r = await library.shelf();
      setBooks(r.books);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  // 책 화면에서 상태를 바꾸고 돌아오면 단이 바뀌어야 한다
  useFocusEffect(
    useCallback(() => {
      savedNotice.take(); // 서재에서 연 쪽지의 「여백을 남겼어요」 — 소비만 한다(알림은 홈 · 책 — F1 §4.4-7). 안 하면 나중에 엉뚱한 화면에 뜬다
      setGoalError(null); // 목표 저장 · 상태 바꾸기 실패 띠는 탭을 다시 열면 걷는다
      setStatusError(null);
      void load();
    }, [load]),
  );

  const removeBookless = (id: number) => setBookless((l) => l.filter((x) => x.id !== id));
  // 맥락 메뉴에서 고른 상태 — 그 책이 그 단으로 옮겨 간다(책 화면 분할 키와 같은 요청)
  async function changeStatus(id: number, next: ShelfStatus) {
    setStatusError(null);
    try {
      const r = await library.setStatus(id, next);
      setBooks((l) => l && l.map((b) => (b.id === id ? r : b)));
    } catch (e) {
      setStatusError(failText(e, '상태를 바꾸지 못했어요 — 잠시 뒤 다시 해 주세요'));
    }
  }
  const toAdd = () => router.push('/add');
  const toScan = () => router.push('/add?scan=1');

  async function chooseGoal(seconds: number) {
    setGoalOpen(false);
    try {
      await reading.setGoal(seconds);
    } catch (e) {
      setGoalError(e instanceof Error ? e.message : String(e));
    }
    await loadDashboard().catch(() => undefined); // 가게가 바뀌어 홈 박스 작은 글도 곧바로 따라온다
  }
  // 다이얼이 놓인 뒤(450ms) · 시트를 끌어 닫을 때 — 고른 값이 있으면 확정(시안 commitDial), 없으면 닫기만
  const commitGoal = () => {
    const s = pick.current;
    pick.current = null;
    if (s === null) setGoalOpen(false);
    else void chooseGoal(s);
  };
  const openGoal = () => {
    pick.current = null;
    setGoalKey((k) => k + 1);
    setGoalOpen(true);
  };

  const goal = dash && { progress: progressOf(dash, now), goal: dash.todayGoalSeconds, measuring: !!dash.hasActiveSession && !!dash.activeStartedAt };
  const line = goal ? libraryGoalLine(goal) : null;
  // 줄 · 시트는 기준 값(가게)이 있을 때만 — 옛 홈 목표 줄 · 시트 그대로 자리만 서재(F1 §4.2-2 · §4.2-5)
  const goalLine =
    !goal || line === null ? null : (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${line}, 바꾸기`} // 보이는 단서를 이름에도 — 음성 제어가 「바꾸기」로 찾는다
        accessibilityHint="하루 목표를 바꿔요"
        onPress={openGoal}
        style={({ pressed }) => [
          gutter,
          { minHeight: layout.hit, justifyContent: 'center', gap: space[1] },
          !stacked && { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] },
          pressed && { backgroundColor: color.pressInk },
        ]}
      >
        {/* 글은 libraryGoalLine을 「 · 」에서 나눈 조각 그대로 — 구분점 자리에 연속 막대(언어 1.11 S9). 큰 글자로 접히면 막대는 뒤 조각에 붙어 간다 */}
        <GoalPieces pieces={goalLinePieces(line)} bars={streakBars(goal.progress, goal.measuring)} />
        {/* 줄이 글처럼만 보여 목표 바꾸는 곳을 못 찾았다(2026-10-25 실기기) — 오른쪽 이동 링크 꼴 단서 */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Txt v="aux" style={{ color: color.text2 }}>
            바꾸기
          </Txt>
          <Icon name="chevron.right" tint={color.text2} />
        </View>
      </Pressable>
    );
  const goalBand = goalError ? (
    <View style={[gutter, { marginTop: space[2] }]}>
      <Notice tone="error" message={goalError} />
    </View>
  ) : null;
  const goalSheet = dash ? (
    <Sheet open={goalOpen} onClose={commitGoal}>
      <View>
        <Txt v="title">하루 목표</Txt>
        <Txt v="aux" style={{ color: color.text2, marginTop: space[1] }}>
          오늘부터 바뀌어요 — 오늘 채웠는지도 새 목표로 봐요
        </Txt>
        <GoalDial
          key={goalKey}
          choices={goalChoices(dash.todayGoalSeconds)}
          current={dash.todayGoalSeconds}
          onChange={(s) => {
            pick.current = s;
          }}
          onSettle={commitGoal}
        />
      </View>
    </Sheet>
  ) : null;

  if (!books) {
    return (
      <TabScreen title="서재">
        <View style={[gutter, { paddingTop: space[4] }]}>
          {loadError ? (
            <Notice tone="error" message={loadError} action={{ label: '다시 불러오기', onPress: () => void load() }} />
          ) : (
            <View style={{ flexDirection: 'row', gap: space[2], alignItems: 'center' }}>
              <ActivityIndicator color={color.ink} />
              <Txt v="aux" style={{ color: color.text2 }}>
                불러오는 중이에요
              </Txt>
            </View>
          )}
        </View>
      </TabScreen>
    );
  }

  if (books.length === 0) {
    return (
      <TabScreen title="서재">
        {goalLine}
        {goalBand}
        <View style={[gutter, { paddingTop: space[8] }]}>
          <Txt v="row">아직 담은 책이 없어요</Txt>
          <Txt v="aux" style={{ color: color.text2, marginTop: space[2] }}>
            제목으로 찾거나, 책 뒤표지의 바코드를 비춰 담을 수 있어요
          </Txt>
          <View style={{ marginTop: space[6], gap: space[3] }}>
            <Button kind="ink" full icon="magnifyingglass" label="제목으로 찾기" onPress={toAdd} />
            <Button kind="outline" full icon="barcode.viewfinder" label="바코드로 담기" onPress={toScan} />
          </View>
        </View>
        <Bookless list={bookless} onRemoved={removeBookless} />
        {goalSheet}
      </TabScreen>
    );
  }

  return (
    <TabScreen title="서재">
      {goalLine}
      {goalBand}
      {statusError ? (
        <View style={[gutter, { marginTop: space[2] }]}>
          <Notice tone="error" message={statusError} />
        </View>
      ) : null}
      <View style={[gutter, { paddingTop: space[2], flexDirection: stacked ? 'column' : 'row', gap: space[2] }]}>
        <View style={stacked ? undefined : { flex: 1 }}>
          <Button kind="outline" icon="magnifyingglass" label="제목으로 찾기" onPress={toAdd} />
        </View>
        <View style={stacked ? undefined : { flex: 1 }}>
          <Button kind="outline" icon="barcode.viewfinder" label="바코드로 담기" onPress={toScan} />
        </View>
      </View>
      {shelfSections(books).map((s) => (
        <View key={s.status} style={{ paddingTop: layout.sectionGap }}>
          <View style={gutter}>
            <SectionLabel label={s.title} count={`${s.books.length}권`} />
          </View>
          {s.books.length === 0 ? (
            <Txt v="aux" style={[gutter, { color: color.text2 }]}>
              {s.empty}
            </Txt>
          ) : (
            <ScrollView
              horizontal
              scrollsToTop={false}
              showsHorizontalScrollIndicator={false}
              style={{ marginTop: space[2] }}
              contentContainerStyle={[gutter, { gap: space[4], alignItems: 'flex-start' }]}
            >
              {s.books.map((b) => (
                <ShelfBook key={b.id} book={b} size={s.status === 'READING' ? 'XL' : 'L'} onStatus={(id, next) => void changeStatus(id, next)} />
              ))}
            </ScrollView>
          )}
        </View>
      ))}
      <Bookless list={bookless} onRemoved={removeBookless} />
      {goalSheet}
    </TabScreen>
  );
}

/** 목표 줄 글 — 첫 조각 · [연속 막대 8 뒤 조각](연속이 있을 때만 — 없으면 칸째 없다). 한 줄 text2 한 색(이 줄의 일은 목표 바꾸기다 — S9) */
function GoalPieces({ pieces, bars }: { pieces: string[]; bars: ReturnType<typeof streakBars> }) {
  const [first, ...rest] = pieces;
  return (
    <View style={{ flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[3] }}>
      <Txt v="aux" style={tnum}>
        {first}
      </Txt>
      {rest.length > 0 ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <StreakBars {...bars} />
          <Txt v="aux" style={tnum}>
            {rest.join(' · ')}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

/** 「책 없는 여백」 단 — 쪽지 줄은 책 화면과 같은 모양(길게 누르거나 VoiceOver 「지우기」로 지운다) · 옮긴 문장이 있으면 그 아래 출처 줄(J84). */
function Bookless({ list, onRemoved }: { list: MarginSummary[]; onRemoved: (id: number) => void }) {
  const [error, setError] = useState<string | null>(null);
  useFocusEffect(useCallback(() => setError(null), [])); // 지우기 실패 알림은 탭을 다시 열면 걷는다
  const section = booklessSection(list);
  if (!section) return null;
  return (
    <View style={[gutter, { paddingTop: layout.sectionGap }]}>
      <SectionLabel label="책 없는 여백" count={section.count} />
      {error ? <Notice tone="error" message={error} /> : null}
      <RowGroup>
        {list.map((m) => (
          <NoteRow
            key={m.id}
            m={m}
            source
            onPress={() => router.push(noteHref(null, m.id))}
            onDelete={() => confirmRemoveNote(m.id, {
                  removed: () => {
                    setError(null);
                    onRemoved(m.id);
                  },
                  failed: setError,
                })}
          />
        ))}
      </RowGroup>
    </View>
  );
}

/** 선반 책 — 표지 + 제목 13/18 500 한 줄 + 메타 조각 2줄까지. 책 하나 = 접근성 요소 하나(REQ-122 — 이름에 저자까지).
 *  누르면 표지가 책 머리로 커지는 시스템 줌 · 길게 누르면 시스템 맥락 메뉴(미리보기 카드 + 상태 셋 · 여백에 글쓰기 — 있는 기능의 지름길만, 책 빼기 없음) */
function ShelfBook({ book, size, onStatus }: { book: MyBookSummary; size: 'XL' | 'L'; onStatus: (id: number, next: ShelfStatus) => void }) {
  const meta = bookMeta(book);
  const { fontScale } = useWindowDimensions();
  const line = (v: 'row' | 'aux' | 'foot', h: number) => h * Math.min(fontScale, type[v].maxScale); // 큰 글자면 줄 높이도 따라 커진다
  const maxMeta = 2 * line('foot', 18); // 각주 줄 18 두 줄
  const wash = useCoverTone(book); // 사진 표지 평균색을 서재에서 먼저 구한다 — 책 화면 머리가 바로 쓴다
  return (
    <Link href={bookHref(book)} asChild>
      <Link.Trigger>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[book.title, book.author, meta].filter(Boolean).join(', ')}
          accessibilityHint="책 화면을 열어요"
          style={{ width: cover[size].width }}
        >
          {({ pressed }) => (
            <>
              <Link.AppleZoom>
                <View>
                  <Cover title={book.title} coverUrl={book.coverUrl} size={size} />
                  {pressed ? <View style={[StyleSheet.absoluteFill, { borderRadius: radius.s, backgroundColor: color.pressInk }]} /> : null}
                </View>
              </Link.AppleZoom>
              <Txt v="foot" w={500} numberOfLines={1} style={{ marginTop: space[2] }}>
                {book.title}
              </Txt>
              {meta ? (
                // 「 · 」에서만 줄이 바뀐다 — 조각이 표지 폭보다 길면 그 조각 안에서 접힌다(언어 1.11 S4)
                <View style={{ marginTop: 2, maxHeight: maxMeta, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap', columnGap: space[1] }}>
                  {metaChunks(meta).map((m) => (
                    <Txt key={m} v="foot" style={tnum}>
                      {m}
                    </Txt>
                  ))}
                </View>
              ) : null}
            </>
          )}
        </Pressable>
      </Link.Trigger>
      {/* 미리보기 카드(시안 .pv — 폭 250 · 위 156 씻김 안 표지 L · 아래 bg 면 12 16) · 줄은 시스템 글꼴(맥락 메뉴 — 언어 1.3.1) */}
      <Link.Preview style={{ width: 250, height: 156 + 24 + line('row', 24) + (book.author ? line('aux', 22) : 0) + (meta ? line('foot', 18) : 0), backgroundColor: color.bg }}>
        <View style={{ height: 156, alignItems: 'center', justifyContent: 'center', backgroundColor: wash }}>
          <Cover title={book.title} coverUrl={book.coverUrl} size="L" />
        </View>
        <View style={{ paddingVertical: space[3], paddingHorizontal: space[4] }}>
          <Txt v="row" numberOfLines={1}>
            {book.title}
          </Txt>
          {book.author ? (
            <Txt v="aux" numberOfLines={1} style={{ color: color.text2 }}>
              {book.author}
            </Txt>
          ) : null}
          {meta ? (
            <Txt v="foot" numberOfLines={1} style={tnum}>
              {meta}
            </Txt>
          ) : null}
        </View>
      </Link.Preview>
      <Link.Menu>
        <Link.Menu inline>
          {SECTIONS.map((s) => (
            <Link.MenuAction key={s.status} title={s.title} isOn={book.status === s.status} onPress={() => s.status !== book.status && onStatus(book.id, s.status)} />
          ))}
        </Link.Menu>
        <Link.MenuAction title="여백에 글쓰기" icon="pencil" onPress={() => router.push(noteHref(book.id))} />
      </Link.Menu>
    </Link>
  );
}
