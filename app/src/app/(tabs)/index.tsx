// 홈(앱 UI 개편 U3a-2 — 언어 3.3 홈 3판 · 1.7 · 1.10). 탭 틀(큰 제목 「오늘」 · 날짜 줄 오른쪽 연속) → 하우징 하나(1행 표지 M · 제목 · 저자 ↔ 측정 키 /
// 2행 판독값 + 작은 글 ↔ 다이얼 / 3행 테이프 — 빈 곳은 서재 탭) → 알림 → 보조 키 「여백에 글쓰기」(박스 책 · 없으면 책 없는 쪽지) → 블로그 최신 3편 + 「더 보기」.
// 책이 하나도 없으면 하우징 대신 소개 · 채움 키 「여백에 글쓰기」 · 담기 키 둘(측정 중이면 하우징이 위). 채움 키는 화면당 하나(REQ-450).
// 목표 줄 · 목표 시트 · 「다른 책」은 없다(서재 맨 위 — J66). 진입 직후 화면을 덮는 것은 0이다. 밀린 시간(부채)은 읽지도 그리지도 않는다(REQ-91).
// U3b: 판독값 자리 굴림 · 테이프 1초 · 바늘 앉음 · 다이얼 딸깍은 부품이, 다이얼 새 칸 selection · 달성 Success · 하우징 안 달성 알림(4초)은 이 화면이 낸다(tickHaptic · goalNoticeStep).
// 그려진 뒤에 생기는 다이얼 · 연속 칸은 opacity로 나타난다(Appear — 3.3 ⑤). 작은 글 대기 ↔ 측정 중 교대는 U3c 몫.
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { blog, reading } from '../../api/client';
import type { BlogPostRow } from '../../api/types';
import { Cover } from '../../components/Cover';
import { Dial } from '../../components/gauge/Dial';
import { Appear, useDrawn } from '../../components/gauge/Appear';
import { Housing } from '../../components/gauge/Housing';
import { MeasureKey } from '../../components/gauge/MeasureKey';
import { Readout } from '../../components/gauge/Readout';
import { StreakBars } from '../../components/gauge/StreakBars';
import { Tape } from '../../components/gauge/Tape';
import { Icon } from '../../components/Icon';
import { StudyHint, useStudyOpen } from '../../components/StudySwitch';
import { TabScreen } from '../../components/TabScreen';
import { Button, Notice, Row, RowGroup, SectionLabel, Swap, Txt, useStacked } from '../../components/ui';
import { dialSegments, headerDateLabel, smallTextParts, streakBars, tickHaptic } from '../../lib/gauge';
import { boxGoalLabel, boxGoalText, progressOf, SESSION_CAP_MS, textChunks } from '../../lib/goalProgress';
import { BLOG_ON, blogSection, type HomeBox, homeBox, writeKeyKind } from '../../lib/home';
import { noteHref, savedNotice } from '../../lib/marginSave';
import { ALREADY_STOPPED, startMeasure, stopMeasure } from '../../lib/measureStart';
import { measureStore } from '../../lib/measureSync';
import { SWAP } from '../../lib/motion';
import { SPACE } from '../../lib/names';
import { haptic, kindOf, pickOne } from '../../lib/haptics';
import { goalNoticeStep } from '../../lib/reminders';
import { useMeasureDashboard } from '../../lib/useMeasureDashboard';
import { useMeasureShortcut } from '../../lib/useMeasureShortcut';
import { useWidgetIntent } from '../../lib/useWidgetIntent';
import { color, cover, layout, space } from '../../theme/tokens';

type NoticeState = { message: string; tone?: 'info' | 'error' } | null;

export default function Home() {
  // 읽기 · 앞으로 올 때 · 포커스 · 1초 틱 · 자정 · 보내기 알림은 훅이 한다(타이머 오프라인 — 캐시 + 기기 원장으로 오프라인에서도 그리고 잰다).
  // 위젯 · LA · 알림은 루트가 맞춘다. 공부 층이 덮고 있으면 세 훅이 쉰다(REQ-565)
  const studyOpen = useStudyOpen();
  const [notice, setNotice] = useState<NoticeState>(null);
  const { dash, now, rolled, cached, loadError, load, gate } = useMeasureDashboard({ mode: 'reading', onNotice: (message) => setNotice({ message }), covered: studyOpen });
  const [busy, setBusy] = useState(false);
  const [posts, setPosts] = useState<BlogPostRow[] | null>(null); // null = 아직 못 읽음(줄 · 빈 문구 없음 — F1 §4.1-3)
  const stacked = useStacked();

  // 여백 쓰기에서 남기고 돌아오면 맨 위 흐름 안 알림(REQ-135) · 블로그 최신 3편을 포커스마다 다시 읽는다(읽는 동안은 앞 값 그대로 — D8)
  useFocusEffect(
    useCallback(() => {
      if (savedNotice.take()) setNotice({ message: '여백을 남겼어요' });
      if (BLOG_ON) void blog.posts(3).then((r) => setPosts(r.posts), () => setPosts(null)); // 못 읽으면 null = 머리 + 「더 보기」만(F1 §4.1-3 · D8) — 기다리지 않아 홈을 막지 않는다
    }, []),
  );

  const measuring = !!dash?.hasActiveSession && !!dash.activeStartedAt;
  const startedAt = measuring && dash?.activeStartedAt ? Date.parse(dash.activeStartedAt) : null;
  const progress = dash ? progressOf(dash, now) : null;
  const drawn = useDrawn(dash !== null); // 값을 한 번 그린 뒤에 생기는 연속 칸만 opacity로 나타난다(3.3 ⑤)

  // 시작 · 정지는 기기 원장에 먼저 적는다(서버를 기다리지 않는다 — REQ-357). busy는 서버에 열린 측정(웹 시작)의 정지만 실제로 기다린다.
  // 기기 쪽은 몇 ms라 busy가 두 번째 탭을 막지 못해 시간 문(gate — 700ms)으로 막는다(REQ-372). load는 훅의 load — 실패를 loadError로 바꾼다
  const deps = { store: measureStore, load };
  async function start(bookId: number | null, bookTitle: string | null) {
    if (busy || !gate()) return;
    setBusy(true);
    setNotice(null);
    const r = await startMeasure(deps, { mode: 'reading', bookId, bookTitle, blocked: !!dash?.study.hasActiveSession });
    if (!r.error) haptic('rigid');
    if (r.error) setNotice({ message: r.error, tone: 'error' });
    setBusy(false);
  }

  async function stop() {
    if (busy || !gate()) return;
    setBusy(true);
    setNotice(null); // 앞 실패 띠(오프라인)가 이번 정지 성공 뒤에 남지 않게 — 공부 화면과 같다
    const r = await stopMeasure({ ...deps, serverStop: reading.stop }, 'reading');
    if (!r.error) haptic('rigid');
    if (r.error) setNotice({ message: r.error, tone: 'error' });
    else if (r.info) setNotice({ message: r.info });
    setBusy(false);
  }

  // 박스 — 이른 반환보다 위(아래 단축키 훅이 쓴다)
  const rest = dash ? homeBox(dash, false) : null; // 측정 전 박스 — null이면 책이 하나도 없다(빈 홈 소개 — F1 §7-2 · §4.6)
  const box = dash && measuring ? homeBox(dash, true) : rest;
  // Option+P · 위젯 = 지금 보이는 측정 버튼(REQ-105 · REQ-274): 측정 중 박스 [측정 종료] · 빈 홈 「책 없이 시간만 재기」 · 측정 전 박스 [읽기 시작]
  const measureButton = !dash || !progress ? null : measuring ? stop : rest === null ? () => start(null, null) : () => start(rest.bookId, rest.title);
  useMeasureShortcut({ button: measureButton, busy, covered: studyOpen }); // 홈엔 시트가 없다(목표 시트는 서재로 — J66) · 덮는 것은 공부 층뿐
  // 위젯 [읽기 시작] · [측정 종료](위젯 확장 REQ-183 · 타이머 오프라인 REQ-370) — 보이는 대시보드로 판정해 같은 버튼을 누른다
  useWidgetIntent({ mode: 'reading', ready: dash !== null, measuring, button: measureButton, onAlreadyStopped: () => setNotice({ message: ALREADY_STOPPED }), covered: studyOpen });

  // 오늘 누적이 바뀐 관측마다 — 달성 글(goalNoticeStep — REQ-178 · 371) · 다이얼 새 칸 · 달성 햅틱(tickHaptic — 달성 success는 그 글이 났을 때만 · 한 순간 하나 pickOne).
  // 처음 읽은 값 · 굴린 값(지난날 기준) · 디스크 값으로는 판정하지 않는다 — 그다음 새 값이 다시 「처음 읽은 값」이다. 목표 0엔 달성이 없다.
  // 달성 글은 홈이 보이고 하우징이 있으면 테이프 자리에 4초(모달 · 축하 효과 없음), 아니면 흐름 안 Notice(돌아와서 읽는다). 햅틱은 홈이 보일 때만
  const focused = useIsFocused();
  const wasFilled = useRef<boolean | null>(null);
  const wasSeconds = useRef<number | null>(null);
  const [goalNote, setGoalNote] = useState<string | null>(null);
  const [kick, setKick] = useState(0);
  useEffect(() => {
    if (!dash || !progress) return;
    const step = goalNoticeStep(wasFilled.current, { rolled, cached, progress, goal: dash.todayGoalSeconds });
    const moments = tickHaptic(wasSeconds.current, progress.todaySeconds, dash.todayGoalSeconds, { rolled, cached, measuring, met: step.message !== null });
    wasFilled.current = step.prev;
    wasSeconds.current = rolled || cached ? null : progress.todaySeconds;
    if (moments.includes('dialSegment')) setKick((k) => k + 1);
    const m = pickOne(moments);
    if (m && focused && !studyOpen) haptic(kindOf(m));
    if (step.message && box && focused && !studyOpen) setGoalNote(step.message);
    else if (step.message) setNotice({ message: step.message });
  }, [progress?.todaySeconds, progress?.filled, progress?.streak, rolled, cached]);
  useEffect(() => {
    if (!goalNote) return;
    const t = setTimeout(() => setGoalNote(null), GOAL_NOTE_MS);
    return () => clearTimeout(t);
  }, [goalNote]);

  if (!dash || !progress) {
    return (
      <TabScreen title="오늘" line={<DateLine now={now} streak={null} />} switchTo="study" aside={<StudyHint />}>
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

  const goalArgs = { progress, goal: dash.todayGoalSeconds, measuring };
  const text = boxGoalText(goalArgs);
  const label = boxGoalLabel(goalArgs);
  const elapsed = startedAt === null ? null : Math.min(now - startedAt, SESSION_CAP_MS) / 1000;
  const noticeBand = notice ? <Notice message={notice.message} tone={notice.tone} announce={!studyOpen} /> : null; // 공부 층에 덮인 동안은 소리 내지 않는다(REQ-576)
  // 한 return — 갈래마다 다른 틀이면 fiber 재사용 함정(T-256). 알림 칸은 하나이고 자리만 둘이다(박스가 있으면 박스 바로 아래 — F1 §4.1-1)
  return (
    <TabScreen title="오늘" line={<DateLine now={now} streak={streakBars(goalArgs)} late={drawn} />} switchTo="study" aside={<StudyHint />}>
      <View style={{ paddingHorizontal: layout.gutter, paddingTop: space[6], gap: space[4] }}>
        {box ? (
          <Box box={box} text={text} label={label} elapsed={elapsed} busy={busy} stacked={stacked} today={progress.todaySeconds} goal={dash.todayGoalSeconds} kick={kick} goalNote={goalNote} onMeasure={() => void measureButton?.()} />
        ) : null}
        {box ? noticeBand : null}
        {rest === null ? <Intro /> : null}
        {box ? null : noticeBand}
        <Button kind={writeKeyKind(box !== null)} full icon="pencil" label="여백에 글쓰기" onPress={() => router.push(noteHref(box?.bookId ?? null))} />
        {rest === null ? <AddRow stacked={stacked} /> : null}
        {rest === null && !measuring ? (
          <View style={{ marginTop: space[4] }}>
            <Button kind="text" label="책 없이 시간만 재기" busy={busy} onPress={() => void start(null, null)} />
          </View>
        ) : null}
      </View>
      {BLOG_ON ? <Blog posts={posts} /> : null}
    </TabScreen>
  );
}

const toLibrary = () => router.navigate('/library');
/** 하우징 안 달성 알림이 테이프 자리에 앉는 시간(언어 1.7-7) */
const GOAL_NOTE_MS = 4000;

/** 큰 제목 위 한 줄 — 날짜(13/18 text2) · 오른쪽 연속 표식(값이 없는 날은 칸째 없다 — 언어 1.7-11) */
function DateLine({ now, streak, late = false }: { now: number; streak: ReturnType<typeof streakBars>; late?: boolean }) {
  return (
    <View style={{ minHeight: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] }}>
      <Txt v="foot" style={{ flexShrink: 1, color: color.text2, fontVariant: ['tabular-nums'] }}>
        {headerDateLabel(now)}
      </Txt>
      {streak ? (
        <Appear late={late}>
          <StreakBars {...streak} />
        </Appear>
      ) : null}
    </View>
  );
}

/**
 * 하우징 안(언어 1.7-1 — 틀은 Housing). 면 전체 = 서재 탭, 안의 키는 따로(둘레 8은 MeasureKey가 뺀다).
 * VoiceOver: 바깥 면은 요소가 아니고 제목 줄(제목 · 작은 글) · 저자 · 키 · (측정 중) 판독값 · 다이얼이 요소다(D7). 작은 글 조각은 제목 줄 라벨이 읽는다.
 */
function Box(p: { box: HomeBox; text: string; label: string; elapsed: number | null; busy: boolean; stacked: boolean; today: number; goal: number; kick: number; goalNote: string | null; onMeasure: () => void }) {
  const { box, text, elapsed } = p;
  const measuring = elapsed !== null;
  const strong = smallTextParts(text).map((c) => c.strong);
  const segments = dialSegments(p.today, p.goal, measuring);
  const drawn = useDrawn(); // 하우징이 그려진 뒤에 생기는 다이얼만 opacity로 나타난다(3.3 ⑤)
  return (
    <Housing onPress={toLibrary}>
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        {box.cover ? <Cover title={box.title} coverUrl={box.coverUrl} size="M" /> : null}
        <View style={{ flex: 1, minWidth: 0, minHeight: cover.M.height, justifyContent: 'space-between', gap: space[2] }}>
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={`${box.title}, ${p.label}`}
            accessibilityHint="서재를 열어요"
            onAccessibilityTap={toLibrary}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
          >
            <Txt v="housing" numberOfLines={p.stacked ? 2 : 1} style={{ flexShrink: 1 }}>
              {box.title}
            </Txt>
            <Icon name="chevron.right" tint={color.text2} />
          </View>
          <View style={p.stacked ? { gap: space[2] } : { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space[2] }}>
            {box.author ? (
              <Txt v="foot" numberOfLines={1} style={[{ color: color.text2 }, !p.stacked && { flex: 1 }]}>
                {box.author}
              </Txt>
            ) : null}
            <MeasureKey measuring={measuring} busy={p.busy} onPress={p.onMeasure} />
          </View>
        </View>
      </View>
      <View style={{ marginTop: space[4], flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <Readout elapsed={elapsed} />
          {/* 대기 ↔ 측정 중 글은 두 겹 위아래 6 / 8 엇갈린 opacity(언어 1.7-10) — 글은 위에서 한 번 계산하고 사라지는 겹은 마지막 그림을 쥔다 */}
          <Swap on={measuring} dist={SWAP.caption}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space[1] }}>
              {textChunks(text).map((s, i) => (
                <Txt key={s} v="aux" w={strong[i] ? 500 : undefined} accessible={false} style={{ color: strong[i] ? color.ink : color.text2 }}>
                  {s}
                </Txt>
              ))}
            </View>
          </Swap>
        </View>
        {segments ? (
          <Appear late={drawn}>
            <Dial segments={segments} todaySeconds={p.today} goal={p.goal} kick={p.kick} />
          </Appear>
        ) : null}
      </View>
      <Tape todaySeconds={p.today} goal={p.goal} measuring={measuring} notice={p.goalNote} />
    </Housing>
  );
}

/** 새 계정 빈 홈 소개(결정 라 안A — F1 §4.1 「새 계정 빈 홈」 · 문구 그대로 — REQ-478) */
function Intro() {
  return (
    <View style={{ gap: space[2] }}>
      <Txt v="row" accessibilityRole="header">
        읽은 것을 내 글로
      </Txt>
      <Txt v="aux" style={{ color: color.text2 }}>
        {`마음에 남은 문장과 생각을 여백에 적어 두세요. AI가 질문을 건네고, 다듬은 글은 ${SPACE}에 올려요`}
      </Txt>
      <View style={{ gap: space[2], marginTop: space[2] }}>
        <Txt v="aux">1 읽는 책을 서재에 담아요</Txt>
        <Txt v="aux">2 남은 문장과 생각을 여백에 적어요</Txt>
        <Txt v="aux">{`3 다듬은 글을 ${SPACE}에 올려요`}</Txt>
      </View>
    </View>
  );
}

/** 빈 홈 담기 입구 — 보조 키 둘 나란히(큰 글자면 세로 — 서재 담기 입구와 같은 꼴) */
function AddRow({ stacked }: { stacked: boolean }) {
  return (
    <View style={{ flexDirection: stacked ? 'column' : 'row', gap: stacked ? space[3] : space[4] }}>
      <View style={stacked ? undefined : { flex: 1 }}>
        <Button kind="outline" label="첫 책 담기" onPress={() => router.push('/add')} />
      </View>
      <View style={stacked ? undefined : { flex: 1 }}>
        <Button kind="outline" label="바코드로 담기" onPress={() => router.push('/add?scan=1')} />
      </View>
    </View>
  );
}

/** 블로그 칸(D14 · REQ-273 — 언어 1.7-12 · 14). 섹션 라벨 오른쪽 「더 보기」는 0편 · 못 읽음에도 조건 없이 단다(블로그 페이지가 글쓰기 입구다) */
function Blog({ posts }: { posts: BlogPostRow[] | null }) {
  const s = blogSection(posts);
  return (
    <View style={{ paddingHorizontal: layout.gutter, paddingTop: space[8] }}>
      <SectionLabel label={SPACE} link={{ label: '더 보기', onPress: () => router.push('/blog') }} />
      {s.rows.length > 0 ? (
        <RowGroup>
          {s.rows.map((r) => (
            <Row key={r.id} title={r.title} meta={r.meta} onPress={() => router.push(`/blog/${r.id}`)} />
          ))}
        </RowGroup>
      ) : null}
      {s.empty ? (
        <Txt v="aux" style={{ color: color.text2 }}>
          {s.empty}
        </Txt>
      ) : null}
    </View>
  );
}
