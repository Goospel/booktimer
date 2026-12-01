// 책 화면(언어 3.5 · 2절 — 확정 시안 G-shelf). 씻김 머리(책 색 방 · 표지 XXL = 서재 줌 도착) → 제목 · 저자 · 「N 읽었어요」(도착 뒤 숫자 굴림 한 번)
// → 분할 키(상태 셋) → 24 → 키 둘(채움 「여백에 글쓰기」 + 보조 「읽기 시작」 — REQ-220 · 275, 가드 bookButtons가 kind · label 앞 두 속성으로 센다) → 「여백」 단.
// 끌어 닫기는 시스템 줌 닫기 몸짓 그대로(앱 코드 0). 쪽지 줄은 길게 누르거나 VoiceOver 동작 「지우기」로 지운다.
import { Link, router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import type { NativeStackNavigationProp } from 'expo-router/native-stack';
import type { ParamListBase } from 'expo-router/react-navigation';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useColorScheme, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, failText, library, margins } from '../../api/client';
import type { BookLine, MarginSummary, ShelfStatus } from '../../api/types';
import { Cover } from '../../components/Cover';
import { confirmRemoveNote, NoteRow } from '../../components/NoteRow';
import { OwlPlate } from '../../components/OwlPlate';
import { Badge, base, Button, Notice, readColumn, RowGroup, SectionLabel, Txt, useStacked } from '../../components/ui';
import { animateTo, useReduced } from '../../lib/animate';
import { arrivalSlots } from '../../lib/arrivalRoll';
import { useCoverTone } from '../../lib/coverTone';
import { durationLabel } from '../../lib/format';
import { haptic } from '../../lib/haptics';
import { noteHref, pendingLeave, savedNotice } from '../../lib/marginSave';
import { startFromBook } from '../../lib/measureStart';
import { loadDashboard, measureStore } from '../../lib/measureSync';
import { transitionFor } from '../../lib/motion';
import { bookSeed, SECTIONS } from '../../lib/shelf';
import { fade, shadow, washEdge } from '../../theme/surfaces';
import { color, cover, layout, radius, space, type } from '../../theme/tokens';

type NoticeState = { message: string; tone?: 'info' | 'error' } | null;

const HAIR = 0.5;
const EDGE = 71; // 위 가장자리(언어 1.7-26)
const tnum = { fontVariant: ['tabular-nums' as const] };

export default function Book() {
  const params = useLocalSearchParams<{ id: string; title?: string; cover?: string }>();
  const id = Number(params.id);
  const [book, setBook] = useState<BookLine | null>(null);
  const head = book ?? bookSeed(params); // 서재가 실어 준 제목 · 표지 — 불러오기 전 첫 프레임의 표지 · 씻김(줌 도착 표적)
  const [notes, setNotes] = useState<MarginSummary[]>([]);
  const [loadError, setLoadError] = useState<{ message: string; notFound: boolean } | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const stacked = useStacked();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const wash = useCoverTone(head);
  const insets = useSafeAreaInsets();
  const headTop = insets.top + space[8]; // 표지 위끝 = 상태 바 + 32(시안 y 80)
  const headHeight = headTop + cover.XXL.height + space[6];
  const [overHead, setOverHead] = useState(true);
  const arrived = useArrived();

  const load = useCallback(async () => {
    try {
      // 방금 떠난 쪽지의 저장(첫 POST · 남은 PUT · 빈 쪽지 지우기)을 상한까지 기다린 뒤 목록을 읽는다 — 「여백을 남겼어요」 아래가 비지 않게
      const [m, list] = await Promise.all([library.materials(id), pendingLeave.wait().then(() => margins.ofBook(id))]);
      setBook(m.book);
      setNotes(list);
      setLoadError(null);
    } catch (e) {
      setLoadError({ message: e instanceof Error ? e.message : String(e), notFound: e instanceof ApiError && e.status === 404 });
    }
  }, [id]);

  // 포커스마다 다시 읽는다 — 쪽지를 쓰고 돌아오면 목록과 알림이 바뀐다
  useFocusEffect(
    useCallback(() => {
      if (savedNotice.take()) setNotice({ message: '여백을 남겼어요' });
      void load();
    }, [load]),
  );

  async function changeStatus(next: ShelfStatus) {
    if (!book || statusBusy || next === book.status) return;
    setStatusBusy(true);
    try {
      const r = await library.setStatus(id, next);
      setBook((b) => (b ? { ...b, status: r.status } : b));
    } catch (e) {
      setNotice({ message: failText(e, '상태를 바꾸지 못했어요 — 잠시 뒤 다시 해 주세요'), tone: 'error' });
    }
    setStatusBusy(false);
  }

  // 시간 문(gate)은 두지 않는다 — 성공하면 화면을 걷어 두 번째 누름이 없고, 그 사이 누름은 starting이 막는다. 재는 중이면 BUSY_ELSEWHERE 띠를 맨 위에 띄우고 머문다(D2)
  async function startReading() {
    if (!book || starting) return;
    setStarting(true);
    setNotice(null);
    const r = await startFromBook({ store: measureStore, load: loadDashboard }, book);
    setStarting(false);
    if (r.started) haptic('rigid');
    if (r.error) setNotice({ message: r.error, tone: 'error' });
    else if (r.started) router.dismissTo('/');
  }

  // 머리(줌 도착 표적)는 book 유무와 상관없이 한 번만 그린다 — 일찍 돌아가면 줌 시작 때 표적이 없어 표지가 화면 전체로 커진다(U5b 리뷰 I1 · 가드 U-268)
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <ScrollView
        contentInsetAdjustmentBehavior="never"
        scrollEventThrottle={16}
        onScroll={(e) => setOverHead(e.nativeEvent.contentOffset.y < headHeight - EDGE)}
        contentContainerStyle={{ paddingBottom: 112 + insets.bottom }} // 본문 아래 112(시안 .bbody) — 아래 가장자리 120 밑으로 마지막 줄이 나온다
      >
        {/* 씻김 머리 — 책 색은 표지와 이 면에만(원칙 4). 위 가장자리부터 표지 아래까지 · 아래 hairline */}
        <View style={{ height: headHeight, paddingTop: headTop, alignItems: 'center', backgroundColor: wash, borderBottomWidth: HAIR, borderBottomColor: color.line }}>
          <Link.AppleZoomTarget>
            <View style={{ width: cover.XXL.width, height: cover.XXL.height }}>
              {head ? <Cover title={head.title} coverUrl={head.coverUrl} size="XXL" /> : null}
            </View>
          </Link.AppleZoomTarget>
        </View>

        <View style={[readColumn, { paddingHorizontal: layout.gutter, paddingTop: space[5] }]}>
          {!book ? (
            loadError ? (
              <Notice
                tone="error"
                message={loadError.message}
                action={
                  loadError.notFound
                    ? { label: '서재로 돌아가기', onPress: () => router.back() }
                    : { label: '다시 불러오기', onPress: () => void load() }
                }
              />
            ) : (
              <View style={{ flexDirection: 'row', gap: space[2], alignItems: 'center', justifyContent: 'center' }}>
                <ActivityIndicator color={color.ink} />
                <Txt v="aux" style={{ color: color.text2 }}>
                  불러오는 중이에요
                </Txt>
              </View>
            )
          ) : (
            <>
              {notice ? (
                <View style={{ marginBottom: space[4] }}>
                  <Notice message={notice.message} tone={notice.tone} />
                </View>
              ) : null}
              <Txt v="title" numberOfLines={2} style={{ textAlign: 'center' }}>
                {book.title}
              </Txt>
              {book.author ? (
                <Txt v="aux" style={{ color: color.text2, textAlign: 'center', marginTop: space[1] }}>
                  {book.author}
                </Txt>
              ) : null}
              {book.readSeconds >= 60 ? <ReadLine seconds={book.readSeconds} arrived={arrived} /> : null}
              {book.isPublic ? (
                <View style={{ marginTop: space[2], alignItems: 'center' }}>
                  <Badge label="공개 책" />
                </View>
              ) : null}

              {/* 분할 키(언어 1.7-21) — 칸 셋 · 사이 8 · 고른 칸 = 눌린 칸(면 bg · 1 mark · 그림자 2″ · 600). 큰 글자면 세로 · 바꾸는 중 0.4 */}
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="읽기 상태"
                style={[{ marginTop: space[5], flexDirection: stacked ? 'column' : 'row', gap: space[2] }, statusBusy && { opacity: 0.4 }]}
              >
                {SECTIONS.map((s) => {
                  const selected = book.status === s.status;
                  return (
                    <Pressable
                      key={s.status}
                      accessibilityRole="radio"
                      accessibilityLabel={s.title}
                      accessibilityHint={selected ? undefined : '책 상태를 바꿔요'}
                      accessibilityState={{ selected, disabled: statusBusy }}
                      disabled={statusBusy}
                      onPress={() => void changeStatus(s.status)}
                      style={[
                        base.segment,
                        { borderRadius: radius.m, paddingHorizontal: space[1] },
                        !stacked && { flex: 1 },
                        selected
                          ? { backgroundColor: color.bg, borderWidth: 1, borderColor: color.mark, boxShadow: shadow(scheme, 'pressed') }
                          : { backgroundColor: color.bg2, borderWidth: HAIR, borderColor: color.line, boxShadow: shadow(scheme, 'key') },
                      ]}
                    >
                      {({ pressed }) => (
                        <>
                          {pressed && !selected ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius.m, backgroundColor: color.pressInk }]} /> : null}
                          <Txt v="key" w={selected ? 600 : undefined} numberOfLines={1} style={{ color: selected ? color.ink : color.text2 }}>
                            {s.title}
                          </Txt>
                        </>
                      )}
                    </Pressable>
                  );
                })}
              </View>

              {/* 같은 일(새 쪽지)을 홈과 같은 말로 — 사용자 확정 2026-10-31(확인 질문 1). 보조 [읽기 시작] = 이 책으로 측정을 열고 홈으로(확인 질문 2 · REQ-275). 분할 키와 24로 가른다(개정 1 S2) */}
              <View style={{ marginTop: space[6], flexDirection: stacked ? 'column' : 'row', gap: space[2] }}>
                <View style={stacked ? undefined : { flex: 1.35 }}>
                  <Button kind="ink" label="여백에 글쓰기" icon="pencil" full onPress={() => router.push(noteHref(book.id))} />
                </View>
                <View style={stacked ? undefined : { flex: 1 }}>
                  <Button kind="outline" label="읽기 시작" lamp="off" full busy={starting} onPress={() => void startReading()} />
                </View>
              </View>

              <View style={{ marginTop: space[8] }}>
                <SectionLabel label="여백" count={notes.length > 0 ? `${notes.length}개` : undefined} />
                {notes.length > 0 ? (
                  <RowGroup>
                    {notes.map((m) => (
                      <NoteRow
                        key={m.id}
                        m={m}
                        onPress={() => router.push(noteHref(book.id, m.id))}
                        onDelete={() => confirmRemoveNote(m.id, { removed: () => setNotes((l) => l.filter((x) => x.id !== m.id)), failed: (message) => setNotice({ message, tone: 'error' }) })}
                      />
                    ))}
                  </RowGroup>
                ) : (
                  // 채움 키는 위 「여백에 글쓰기」 하나 — 빈 묶음 안에 두지 않는다
                  <View style={{ marginTop: space[2] }}>
                    <OwlPlate size={56} />
                    <Txt v="row" style={{ marginTop: space[4] }}>
                      아직 남긴 여백이 없어요
                    </Txt>
                    <Txt v="aux" style={{ color: color.text2, marginTop: space[2] }}>
                      읽다가 마음에 남은 문장이나 생각을 적어 두세요. 쪽지를 쓰다가 AI에게 질문을 받을 수 있어요
                    </Txt>
                  </View>
                )}
              </View>
            </>
          )}
        </View>
      </ScrollView>
      {/* 위 가장자리 71 — 씻김 머리 위에선 씻김색 · 지나면 바탕색(언어 1.7-26) · 아래 120(쌓는 화면은 앱이) */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: EDGE, backgroundImage: overHead ? washEdge(wash) : fade(scheme, 'top') }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 120, backgroundImage: fade(scheme, 'bottom') }} />
    </View>
  );
}

/** 줌이 끝나면(transitionEnd) 한 번 참 — 굴림 신호. 이벤트가 오지 않는 길(복원 등)엔 700ms 뒤 참으로 물러난다(숫자가 0에 멈춰 있지 않게) */
function useArrived() {
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const off = navigation.addListener('transitionEnd', (e) => !e.data.closing && setArrived(true));
    const t = setTimeout(() => setArrived(true), 700);
    return () => {
      off();
      clearTimeout(t);
    };
  }, [navigation]);
  return arrived;
}

/** 「N시간 N분 읽었어요」 — 15/22 500 ink tabular 가운데. 숫자만 0 → 제 값으로 한 번 굴린다(판 스프링 · 줄이기면 바로). 읽히는 건 글 하나 */
function ReadLine({ seconds, arrived }: { seconds: number; arrived: boolean }) {
  const label = `${durationLabel(seconds)} 읽었어요`;
  const line = 22 * Math.min(useWindowDimensions().fontScale, type.aux.maxScale); // 큰 글자면 줄 높이도 커진다
  return (
    <View accessible accessibilityLabel={label} style={{ marginTop: 2, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
      {arrivalSlots(label).map((s, i) =>
        s.digit ? (
          <RollDigit key={i} to={s.to} run={arrived} line={line} />
        ) : (
          <Txt key={i} v="aux" w={500} style={tnum}>
            {s.text.replace(/ /g, ' ')}
          </Txt>
        ),
      )}
    </View>
  );
}

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

function RollDigit({ to, run, line }: { to: number; run: boolean; line: number }) {
  const reduced = useReduced();
  const y = useSharedValue(0);
  useEffect(() => {
    if (run || reduced) animateTo(y, -to * line, transitionFor('plate', { reduced, prop: 'transform' }));
  }, [run, to, line, reduced, y]);
  const roll = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <View style={{ height: line, overflow: 'hidden' }}>
      <Animated.View style={roll}>
        {/* 칸 높이를 직접 준다 — 글자가 잰 높이는 1px 올림돼 -to*line 굴림과 칸마다 어긋난다(D2 1-5 · Readout과 같은 함정) */}
        {DIGITS.map((d, i) => (
          <Txt key={i} v="aux" w={500} style={[tnum, { height: line }]}>
            {d}
          </Txt>
        ))}
      </Animated.View>
    </View>
  );
}
