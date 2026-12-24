// 공부 화면(앱 UI 개편 U4 — 언어 3.6 iPhone · 3.10 iPad · REQ-457 · 463 · 464). 탭이 아니라 홈 왼쪽의 층이다 — StudySwitch가 그린다(공부 전환 설계 2026-12-04 · REQ-560).
// 홈의 계기를 크게 키운 판: 하우징 하나 =
// 1행(표지 M · 제목 · 저자 ↔ 측정 키 — 측정 전 · 측정 중 같은 자리 · 같은 크기, 라벨 · 램프만 바뀐다) / 그 아래만 교대 —
// 측정 전 「오늘 공부 …」 + 멈춘 테이프(오늘 누적) · 측정 중 하우징이 아래 시스템 층 위 16까지 차고 시계 묶음(「공부 중」 · 큰 시계 · 오늘 공부)이 가운데 · 테이프 바닥.
// 측정 중엔 공부 서재가 빠진다. iPad 1144 이상이면 측정 전 두 칸 [하우징 640 | 공부 서재] · 측정 중 하우징이 가운데로 옮겨 간다(판 스프링).
// 하루 목표 · 연속 · 회당 시간 · 회독은 없다(사용자 결정 — 다이얼 · 목표 눈금 0). 공부 책에는 글쓰기 · 여백 진입을 두지 않는다(v1 §4.1) — 공부 필기(1행 「필기」)만 둔다(2026-12-21). 진입 직후 덮는 것 0.
// 한 return — 측정 중 이른 return은 키를 다른 틀에서 다시 만든다(T-256 · REQ-463 가드).
import { router } from 'expo-router';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { study } from '../api/client';
import type { StudyBook } from '../api/types';
import { animateTo, useReduced } from '../lib/animate';
import { durationLabel, objectParticle } from '../lib/format';
import { nextMidnightOf, SESSION_CAP_MS } from '../lib/goalProgress';
import { haptic } from '../lib/haptics';
import { ALREADY_STOPPED, BUSY_ELSEWHERE, READING_NOW, startMeasure, stopMeasure } from '../lib/measureStart';
import { measureStore } from '../lib/measureSync';
import { transitionFor } from '../lib/motion';
import { studyLayout } from '../lib/studyLayout';
import { studyNoteHref } from '../lib/studyNoteRoute';
import { defaultStudyBook, removeStudyBook, studyMeta } from '../lib/studyShelf';
import { studyToday } from '../lib/studyTimer';
import { useMeasureDashboard } from '../lib/useMeasureDashboard';
import { useMeasureShortcut } from '../lib/useMeasureShortcut';
import { useWidgetIntent } from '../lib/useWidgetIntent';
import { color, cover, layout, space } from '../theme/tokens';
import { Cover } from './Cover';
import { Appear, useDrawn } from './gauge/Appear';
import { Housing } from './gauge/Housing';
import { MeasureKey } from './gauge/MeasureKey';
import { Readout } from './gauge/Readout';
import { Tape } from './gauge/Tape';
import { useStudyOpen } from './StudySwitch';
import { TabScreen } from './TabScreen';
import { Badge, Button, Notice, SectionLabel, Txt, useStacked } from './ui';

const HAIR = 0.5;

/** 알림 자리는 둘이고 상태는 하나다 — 시작 · 정지 실패는 하우징 아래, 빼기 실패는 공부 서재 단 맨 위(사양 §8-20). */
type NoticeState = { message: string; tone?: 'info' | 'error'; at: 'bar' | 'shelf' } | null;

export function Study() {
  // 대시보드 한 번으로 그린다(study 필드). 읽기 · 앞으로 올 때 · 포커스 · 1초 틱 · 자정 · 보내기 알림은 홈과 같은 훅(타이머 오프라인 — 캐시 + 기기 원장),
  // 위젯 · LA는 루트가 같은 값으로 맞춘다(사양 §8-12). 큰 시계도 이 훅의 1초 틱(now)으로 굴린다 — 따로 틱을 돌리지 않는다(U3b 한 틱)
  // 닫혀 있으면(홈이 보이면) 세 훅이 쉰다 — 다시 읽기 · 위젯 · ⌥P · 알림은 보이는 쪽만(REQ-565)
  const studyOpen = useStudyOpen();
  const [notice, setNotice] = useState<NoticeState>(null);
  const { dash, now, loadError, load, gate } = useMeasureDashboard({ mode: 'study', onNotice: (message) => setNotice({ message, at: 'bar' }), covered: !studyOpen });
  const [busy, setBusy] = useState(false);
  const [pickedId, setPickedId] = useState<number | null>(null);
  const stacked = useStacked();
  const drawn = useDrawn(dash !== null); // 값을 한 번 그린 뒤에 바뀌는 칸(지금 책 · 측정 판 · 공부 서재)만 opacity로 나타난다

  const s = dash?.study;
  const measuring = !!s?.hasActiveSession && !!s.activeStartedAt;
  // 막힘 띠(독서 측정 중 [공부 시작]에서만 나는 글)는 독서 측정이 끝나면 걷는다 — 거르기만 하면 다시 독서를 켰을 때 낡은 막힘 띠가 되살아난다(설계 10절)
  useEffect(() => {
    if (!dash?.hasActiveSession) setNotice((n) => (n?.message === BUSY_ELSEWHERE ? null : n));
  }, [dash?.hasActiveSession]);

  // Option+P가 그대로 부르는 처리기 둘(사양 §5.1 — 아래 useMeasureShortcut). 기기 원장에 먼저 적는다(REQ-357) · 700ms 안의 두 번째 누름은 버린다(REQ-372)
  const deps = { store: measureStore, load };
  async function start(bookId: number | null, bookTitle: string | null) {
    if (busy || !gate()) return;
    setBusy(true);
    setNotice(null);
    const r = await startMeasure(deps, { mode: 'study', bookId, bookTitle, blocked: !!dash?.hasActiveSession });
    if (!r.error) haptic('rigid');
    if (r.error) setNotice({ message: r.error, tone: 'error', at: 'bar' });
    setBusy(false);
  }

  async function stop() {
    if (busy || !gate()) return;
    setBusy(true);
    setNotice(null);
    const r = await stopMeasure({ ...deps, serverStop: study.stop }, 'study');
    if (!r.error) haptic('rigid');
    if (r.error) setNotice({ message: r.error, tone: 'error', at: 'bar' });
    else if (r.info) setNotice({ message: r.info, at: 'bar' });
    setBusy(false);
  }

  function pick(id: number) {
    setNotice(null);
    setPickedId(id);
  }

  function confirmRemove(b: StudyBook) {
    Alert.alert(`『${b.title}』${objectParticle(b.title)} 공부 서재에서 뺄까요?`, '그 책으로 잰 공부 시간은 지워지지 않아요', [
      { text: '취소', style: 'cancel' },
      { text: '빼기', style: 'destructive', onPress: () => void remove(b.id) },
    ]);
  }

  async function remove(id: number) {
    setNotice(null);
    const r = await removeStudyBook({ remove: study.remove, reload: load }, id);
    if (r.error) setNotice({ message: r.error, tone: 'error', at: 'shelf' });
  }

  // 지금 책 — 이른 반환보다 위(아래 단축키 훅이 쓴다)
  const book = s ? defaultStudyBook(s.books, s.recentBookId, pickedId) : null;
  // Option+P = 지금 보이는 측정 버튼(REQ-105): 측정 중 「측정 종료」 · 측정 전 「공부 시작」 · 빈 서재 「책 없이 시간만 재기」
  useMeasureShortcut({ button: !dash || !s ? null : measuring ? stop : book ? () => start(book.id, book.title) : () => start(null, null), busy, covered: !studyOpen });
  // 위젯 「공부 중」 [측정 종료](위젯 확장 REQ-183 · 타이머 오프라인 REQ-370 — 보이는 대시보드로 판정) — 시작 처리기는 넘기지 않는다(위젯엔 공부 시작 주소가 없다)
  useWidgetIntent({ mode: 'study', ready: dash !== null, measuring, button: measuring ? stop : null, onAlreadyStopped: () => setNotice({ message: ALREADY_STOPPED, at: 'bar' }), covered: !studyOpen });

  // iPad 두 칸(REQ-457) — 서재에 책이 있을 때만(빈 서재는 한 단 안내). 측정이 켜지고 꺼질 때만 하우징이 왼쪽 칸 ↔ 가운데를 옮겨 간다 —
  // 회전 · 분할로 갈래가 바뀌는 순간은 움직이지 않는다. 줄이기면 옮겨 가지 않는다(교대는 opacity만 — 언어 1.8)
  const lay = studyLayout(useWindowDimensions().width);
  const wide = lay.cols === 2 && book !== null ? lay : null;
  const reduced = useReduced();
  const slide = useSharedValue(0);
  const was = useRef(measuring);
  useLayoutEffect(() => {
    if (was.current === measuring) return;
    was.current = measuring;
    if (!wide || !drawn || reduced) return; // 처음 그릴 때(측정 중으로 열림)는 제자리
    const dx = (wide.gap + wide.shelf) / 2; // 왼쪽 칸 x ↔ 가운데 x(1180이면 222 — 시안 G-study-ipad)
    slide.value = measuring ? -dx : dx;
    animateTo(slide, 0, transitionFor('plate', { reduced, prop: 'transform' }));
  }, [measuring]);
  const slideStyle = useAnimatedStyle(() => ({ transform: [{ translateX: slide.value }] }));

  if (!dash || !s) {
    return (
      <TabScreen title="공부" fill={false} switchTo="reading">
        <View style={{ paddingHorizontal: layout.gutter, paddingTop: space[6] }}>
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

  const startedAt = measuring && s.activeStartedAt ? Date.parse(s.activeStartedAt) : null;
  const today = studyToday({ todaySeconds: s.todaySeconds, activeStartedAt: startedAt, now, nextMidnight: nextMidnightOf(now) });
  const elapsed = startedAt === null ? null : Math.min(now - startedAt, SESSION_CAP_MS) / 1000;
  // 누르는 곳이 아니다 — 공부엔 목표가 없다(홈 목표 줄과 다르다 — 사양 §8-2)
  const todayText = `오늘 공부 ${durationLabel(today)}`;
  const band = (at: 'bar' | 'shelf' | 'any') =>
    notice && (at === 'any' || notice.at === at) ? <Notice message={notice.message} tone={notice.tone} /> : null;
  const toAdd = () => router.push('/add?shelf=study');
  const toScan = () => router.push('/add?shelf=study&scan=1');
  // 1행의 책 — 측정 중이면 재는 책(책 없이 재면 키만), 측정 전이면 지금 책
  const rowBook = measuring ? s.activeBook : book;
  const gutter = wide ? wide.outer : layout.gutter;
  // 독서를 재는 중이면 미리 알림(정보 띠 — REQ-576). 그리기는 열림과 무관하다(끄는 동안 층과 함께 들어온다) · 소리 내 읽기만 공부가 열렸을 때.
  // [공부 시작]을 누르면 같은 자리가 막힘 띠가 된다(띠 하나 — 시안 G-switch 331-341)
  const pre = !measuring && dash.hasActiveSession ? <Appear late><Notice message={READING_NOW} announce={studyOpen} /></Appear> : null;
  const bar = band(measuring ? 'any' : 'bar') ?? pre;

  return (
    <TabScreen title="공부" fill={measuring} width={wide?.width} gutter={gutter} switchTo="reading">
      <View
        style={{
          flexGrow: measuring ? 1 : 0,
          paddingHorizontal: gutter,
          paddingTop: space[6],
          flexDirection: wide ? 'row' : 'column',
          justifyContent: wide && measuring ? 'center' : 'flex-start',
          alignItems: wide && !measuring ? 'flex-start' : 'stretch',
          gap: wide ? wide.gap : 0,
        }}
      >
        {book || measuring ? (
          <Animated.View style={[wide ? { width: wide.housing } : null, { flexGrow: measuring && !wide ? 1 : 0 }, slideStyle]}>
            <Housing fill={measuring}>
              <View style={{ flexDirection: 'row', gap: space[3] }}>
                {rowBook ? (
                  <Appear key={`c${rowBook.id}`} late={drawn}>
                    <Cover title={rowBook.title} coverUrl={rowBook.coverUrl} size="M" />
                  </Appear>
                ) : null}
                <View style={{ flex: 1, minWidth: 0, minHeight: rowBook ? cover.M.height : undefined, justifyContent: 'space-between', gap: space[2] }}>
                  {rowBook ? (
                    <Appear key={`t${rowBook.id}`} late={drawn}>
                      <Txt v="housing" numberOfLines={2}>
                        {rowBook.title}
                      </Txt>
                    </Appear>
                  ) : null}
                  <View style={stacked ? { gap: space[2] } : { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space[2] }}>
                    {rowBook?.author ? (
                      <Txt v="foot" numberOfLines={1} style={[{ color: color.text2 }, !stacked && { flex: 1 }]}>
                        {rowBook.author}
                      </Txt>
                    ) : null}
                    {/* 공부 필기(2026-12-21) — 측정 전 · 중 같은 자리. 채움(ink) 아님 · 램프 없음(측정 키가 하나뿐이게 — REQ-450 · 463) */}
                    {rowBook ? <Button kind="outline" icon="square.and.pencil" label="필기" onPress={() => router.push(studyNoteHref(rowBook.id))} /> : null}
                    <MeasureKey measuring={measuring} busy={busy} label="공부 시작" onPress={() => void (measuring ? stop() : book && start(book.id, book.title))} />
                  </View>
                </View>
              </View>
              {measuring ? (
                // 시계 묶음 — 1행과 테이프 사이 가운데(남는 높이를 다 가진다 · 테이프는 저절로 바닥). 램프 없음(램프는 키에 하나 — 언어 3.6 ST6)
                <View style={{ flexGrow: 1, justifyContent: 'center' }}>
                  <Appear key="run" late={drawn} rise={8}>
                    <Txt v="foot" w={500} style={{ color: color.text2 }}>
                      공부 중
                    </Txt>
                    <View style={{ marginTop: space[2] }}>
                      <Readout big elapsed={elapsed} />
                    </View>
                    <Txt v="aux" style={{ marginTop: space[2], color: color.text2, fontVariant: ['tabular-nums'] }}>
                      {todayText}
                    </Txt>
                  </Appear>
                </View>
              ) : today > 0 ? (
                <Appear key="idle" late={drawn}>
                  <Txt v="aux" style={{ marginTop: space[4], color: color.text2, fontVariant: ['tabular-nums'] }}>
                    {todayText}
                  </Txt>
                </Appear>
              ) : null}
              {/* 같은 테이프가 측정 전(멈춤 — 오늘 누적) · 측정 중(1초 −8 · 바늘 켜짐)을 잇는다. 공부엔 목표가 없어 목표 눈금 0 */}
              <Tape todaySeconds={today} goal={0} measuring={measuring} />
            </Housing>
            {bar ? <View style={{ marginTop: space[4] }}>{bar}</View> : null}
          </Animated.View>
        ) : null}
        {measuring ? null : (
          <Appear late={drawn}>
            {book ? (
              <View style={wide ? { width: wide.shelf } : { paddingTop: space[8] }}>
                <SectionLabel label="공부 서재" count={`${s.books.length}권`} />
                {band('shelf')}
                <View style={{ marginTop: space[2], flexDirection: stacked ? 'column' : 'row', gap: space[2] }}>
                  <View style={stacked ? undefined : { flex: 1 }}>
                    <Button kind="outline" icon="magnifyingglass" label="제목으로 찾기" onPress={toAdd} />
                  </View>
                  <View style={stacked ? undefined : { flex: 1 }}>
                    <Button kind="outline" icon="barcode.viewfinder" label="바코드로 담기" onPress={toScan} />
                  </View>
                </View>
                <View style={{ marginTop: space[2] }}>
                  {s.books.map((b) => (
                    <StudyRow key={b.id} book={b} current={b.id === book.id} stacked={stacked} onPress={() => pick(b.id)} onRemove={() => confirmRemove(b)} />
                  ))}
                </View>
              </View>
            ) : (
              <Empty today={today > 0 ? todayText : null} notice={band('any') ?? pre} busy={busy} onAdd={toAdd} onScan={toScan} onBookless={() => void start(null, null)} />
            )}
          </Appear>
        )}
      </View>
    </TabScreen>
  );
}

/** 빈 공부 서재(언어 3.6) — 채움 키 「제목으로 찾기」 · 보조 「바코드로 담기」 · 동작 링크 「책 없이 시간만 재기」(여기서만 — 사양 §8-6) */
function Empty(p: { today: string | null; notice: ReactNode; busy: boolean; onAdd: () => void; onScan: () => void; onBookless: () => void }) {
  return (
    <View style={{ paddingTop: space[8] }}>
      {p.today ? (
        <Txt v="aux" style={{ marginBottom: space[8], color: color.text2, fontVariant: ['tabular-nums'] }}>
          {p.today}
        </Txt>
      ) : null}
      <Txt v="row">아직 담은 공부 책이 없어요</Txt>
      <Txt v="aux" style={{ marginTop: space[2], color: color.text2 }}>
        공부할 책을 담으면 여기서 책마다 공부 시간을 잴 수 있어요
      </Txt>
      <View style={{ marginTop: space[6], gap: space[3] }}>
        {p.notice}
        <Button kind="ink" full icon="magnifyingglass" label="제목으로 찾기" onPress={p.onAdd} />
        <Button kind="outline" full icon="barcode.viewfinder" label="바코드로 담기" onPress={p.onScan} />
      </View>
      <View style={{ marginTop: space[8], alignSelf: 'flex-start' }}>
        <Button kind="text" label="책 없이 시간만 재기" busy={p.busy} onPress={p.onBookless} />
      </View>
    </View>
  );
}

/** 공부 서재 책 행(언어 1.7-12 책 행) — 표지 S 세로 조판 · 제목 17/24 500 → 4 → 저자 → 4 → 메타 · 「지금 책」 배지 · 행마다 아래 hairline(마지막 포함) · 길게 눌러 빼기 */
function StudyRow(p: { book: StudyBook; current: boolean; stacked: boolean; onPress: () => void; onRemove: () => void }) {
  const { book } = p;
  const meta = studyMeta(book.totalSeconds);
  const label = [book.title, book.author, meta].filter(Boolean).join(', ');
  const badge = p.current ? <Badge label="지금 책" /> : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={p.current ? undefined : '지금 책으로 골라요'}
      accessibilityState={{ selected: p.current }}
      accessibilityActions={[{ name: 'remove', label: '서재에서 빼기' }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'remove' && p.onRemove()}
      onLongPress={p.onRemove}
      onPress={p.onPress}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[3],
          paddingVertical: space[3],
          borderBottomWidth: HAIR,
          borderBottomColor: color.line,
        },
        pressed && { backgroundColor: color.pressInk },
      ]}
    >
      <Cover title={book.title} coverUrl={book.coverUrl} size="S" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt v="row" numberOfLines={2}>
          {book.title}
        </Txt>
        {book.author ? (
          <Txt v="foot" style={{ marginTop: space[1], color: color.text2 }}>
            {book.author}
          </Txt>
        ) : null}
        {meta ? (
          <Txt v="foot" style={{ marginTop: space[1], color: color.text2, fontVariant: ['tabular-nums'] }}>
            {meta}
          </Txt>
        ) : null}
        {p.stacked && badge ? <View style={{ marginTop: space[1] }}>{badge}</View> : null}
      </View>
      {/* 감싼다 — Badge의 alignSelf flex-start가 행의 alignItems center를 이겨 맨 위로 붙는다(확정 그림은 세로 가운데) */}
      {p.stacked || !badge ? null : <View>{badge}</View>}
    </Pressable>
  );
}
