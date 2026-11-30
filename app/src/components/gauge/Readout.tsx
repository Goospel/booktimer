// 판독값(언어 1.7-9) — Mono 48/52 · −1 · 대기 text2 「0:00」 · 측정 중 ink clockLabel 꼴 · 큰 글자 상한 1.0(단계 readout이 진다).
// 측정 중엔 자리마다 0~9(초 · 분 십의 자리 0~5) 기둥을 translateY로 굴린다(판 스프링 — 판정은 lib rollSlots) · 줄이기면 바로 바뀐다 · 새 자리는 opacity로.
// 대기 「0:00」 ↔ 측정 중 판독값은 같은 자리 두 겹 opacity로 교대한다(U3b 리뷰 — 줄이기면 150ms linear).
// 자리 칸 위아래 8 = bg2 → 투명 덮개(시안 .roll mask — 하우징이 불투명이라 마스크 대신 덮개, 계획 D14).
// big = 공부 큰 시계(Mono 104/104 · −2.5 · 덮개 12 — 시안 G-study:133) · 한 줄 · 넘치면 칸 폭에 맞춰 줄인다(scale — 시안 clockFit · 자리 수가 바뀔 때만 바뀐다).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { animateTo, useReduced } from '../../lib/animate';
import { clockLabel, durationLabel } from '../../lib/format';
import { type RollSlot, rollSlots } from '../../lib/gauge';
import { transitionFor } from '../../lib/motion';
import { clockFit } from '../../lib/studyLayout';
import { fade } from '../../theme/surfaces';
import { color } from '../../theme/tokens';
import { Txt } from '../ui';

const SIZE = { readout: { line: 52, edge: 8 }, bigClock: { line: 104, edge: 12 } } as const;
type Size = keyof typeof SIZE;
/** 끝 칸(0)까지 판 스프링(517ms)이 앉은 뒤 첫 칸(0)으로 — 같은 글자라 보이지 않는다(시안 560ms) */
const WRAP_MS = 560;
const COLUMN = { 10: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0], 6: [0, 1, 2, 3, 4, 5, 0] } as Record<number, number[]>;

function Slot({ slot, v }: { slot: RollSlot; v: Size }) {
  const LINE = SIZE[v].line;
  const reduced = useReduced();
  const y = useSharedValue(-slot.idx * LINE);
  const shown = useSharedValue(slot.used ? 1 : 0);
  useEffect(() => {
    animateTo(y, -slot.idx * LINE, slot.anim ? transitionFor('plate', { reduced, prop: 'transform' }) : { type: 'instant' });
    if (slot.colon || slot.idx !== slot.top) return;
    const t = setTimeout(() => (y.value = 0), WRAP_MS);
    return () => clearTimeout(t);
  }, [slot.idx, slot.anim]);
  useEffect(() => {
    animateTo(shown, slot.used ? 1 : 0, transitionFor('plate', { reduced, prop: 'opacity' }));
  }, [slot.used]);
  const roll = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const fadeIn = useAnimatedStyle(() => ({ opacity: shown.value }));
  return (
    <Animated.View style={[{ height: LINE, overflow: 'hidden' }, !slot.used && { width: 0 }, fadeIn]}>
      {slot.colon ? (
        <Txt v={v} accessible={false}>:</Txt>
      ) : (
        <>
          {/* 폭 잡이 — 고정폭 글꼴의 한 자리 */}
          <Txt v={v} accessible={false} style={{ opacity: 0 }}>0</Txt>
          <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, roll]}>
            {COLUMN[slot.top].map((n, i) => (
              <Txt key={i} v={v} accessible={false}>{String(n)}</Txt>
            ))}
          </Animated.View>
        </>
      )}
    </Animated.View>
  );
}

export function Readout({ elapsed, big = false }: { elapsed: number | null; big?: boolean }) {
  const v: Size = big ? 'bigClock' : 'readout';
  const { line: LINE, edge: EDGE } = SIZE[v];
  const [w, setW] = useState(0);
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const label = elapsed === null ? null : clockLabel(elapsed);
  const prev = useRef<RollSlot[] | null>(null);
  const slots = useMemo(() => (label === null ? null : rollSlots(prev.current, label)), [label]);
  useEffect(() => {
    prev.current = slots; // 측정이 끝나면 null — 다음 측정의 첫 읽기는 굴리지 않는다
  }, [slots]);

  // 대기 ↔ 측정 중은 같은 자리 두 겹 opacity(판 스프링 · 언어 1.7-9) — 측정이 끝나 사라지는 동안엔 마지막 값을 그대로 그린다
  const reduced = useReduced();
  const live = slots !== null;
  const kept = useRef(slots);
  if (slots) kept.current = slots;
  const on = useSharedValue(live ? 1 : 0);
  useEffect(() => {
    animateTo(on, live ? 1 : 0, transitionFor('plate', { reduced, prop: 'opacity' }));
  }, [live]);
  const idle = useAnimatedStyle(() => ({ opacity: 1 - on.value }));
  const run = useAnimatedStyle(() => ({ opacity: on.value }));
  // 큰 시계가 줄면(scale · 가운데 기준) 자리 칸의 잘림 창도 세로 가운데로 준다 — 덮개도 같은 배율 · 같은 자리로(U4 리뷰 M1)
  const k = big && label ? clockFit(w, label) : 1;
  const inset = (LINE * (1 - k)) / 2;
  return (
    <View style={{ height: LINE }} onLayout={big ? (e) => setW(e.nativeEvent.layout.width) : undefined}>
      {/* 대기 「0:00」은 그림이다 — 측정 전 상태는 키 · 작은 글이 읽힌다 */}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0 }, idle]}>
        <Txt v={v} numberOfLines={1} accessible={false} style={{ color: color.text2 }}>
          0:00
        </Txt>
      </Animated.View>
      {kept.current ? (
        <Animated.View
          accessible={live}
          accessibilityElementsHidden={!live}
          importantForAccessibility={live ? 'auto' : 'no-hide-descendants'}
          accessibilityLabel={live ? `측정 중, ${durationLabel(elapsed ?? 0)}` : undefined}
          style={[{ flexDirection: 'row', alignSelf: 'flex-start' }, k < 1 ? { transformOrigin: 'left center', transform: [{ scale: k }] } : null, run]}
        >
          {[...kept.current].reverse().map((s, i) => (
            <Slot key={i} slot={s} v={v} />
          ))}
        </Animated.View>
      ) : null}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: inset, height: EDGE * k, backgroundImage: fade(scheme, 'rollTop') }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: inset, height: EDGE * k, backgroundImage: fade(scheme, 'rollBottom') }} />
    </View>
  );
}
