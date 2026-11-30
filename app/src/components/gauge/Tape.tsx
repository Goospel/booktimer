// 눈금 테이프(언어 1.7-7 · 1.7-8) — 하우징 3행: 높이 96 · 안쪽 폭 꽉(좌우 −16) · 위 hairline · 1초 = 8pt · 바닥선(위끝에서 66) · 분 숫자 Mono 13/16 text2(바닥선 아래 3) ·
// 0분 왼쪽은 비운다 · 목표 눈금 signal 3×20(측정 중 · 창 안) · 양 끝 56 = bg2 → 투명 덮개 · 바늘(꺼짐 mark · 켜짐 signal — 두 겹 opacity · 측정 시작 때 6 위에서 앉는다).
// 판독 글은 없다(REQ-449 — 세 번째 시계 0). 테이프 그림은 VoiceOver가 건너뛴다.
// U3b 움직임: 측정 중 · 화면이 보일 때 1초마다 −8(테이프 스프링). 띠는 오늘 0초 자리를 원점으로 두고 분 칸을 그 자리에 놓는다 — 분이 넘어가도 띠를 되감지 않는다.
// 한 걸음(+1초)이 아니면(첫 읽기 · 다른 탭에서 돌아옴 · 앱이 뒤에 있다 옴 · 고친 값) 바로 그 자리로. 줄이기면 서고 값만 바뀐다.
// 목표 달성 순간엔 테이프 자리에 하우징 안 알림이 4초 앉는다(글은 화면이 goalNoticeStep에서 받아 넘긴다 — REQ-178).
import { useIsFocused } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, useColorScheme, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { animateTo, useReduced } from '../../lib/animate';
import { tapeWindow } from '../../lib/gauge';
import { transitionFor } from '../../lib/motion';
import { fade, tapeTicks } from '../../theme/surfaces';
import { color, radius, space } from '../../theme/tokens';
import { Icon } from '../Icon';
import { Txt } from '../ui';

const HAIR = 0.5;
const HEIGHT = 96;
const STRIP_TOP = 12;
const STRIP_H = 54; // 바닥선 = STRIP_TOP + STRIP_H = 66
const STRIP_W = 4 * 480; // 지금 분 −1 ~ +2
const SEC_PT = 8;
const LABEL_W = 64; // 세 자리 분(최대 370)이 큰 글자 2배에서도 한 줄
const EDGE = 56;
const LIFT = 6; // 바늘 꺼짐 자리 · 알림 교대 엇갈림

function Needle({ tint }: { tint: typeof color.ink }) {
  return (
    <>
      <View style={{ position: 'absolute', left: -2, top: 0, width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderTopWidth: 5, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: tint }} />
      <View style={{ position: 'absolute', left: 1, top: 4, bottom: 0, width: 2, backgroundColor: tint }} />
    </>
  );
}

export function Tape(p: { todaySeconds: number; goal: number; measuring: boolean; notice?: string | null }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const reduced = useReduced();
  const focused = useIsFocused();
  const s = Math.max(0, Math.floor(p.todaySeconds));
  const w = tapeWindow(s, p.goal, p.measuring);

  const x = useSharedValue(-s * SEC_PT);
  const last = useRef(s);
  useEffect(() => {
    const step = p.measuring && focused && s === last.current + 1;
    last.current = s;
    animateTo(x, -s * SEC_PT, step ? transitionFor('tape', { reduced, prop: 'transform' }) : { type: 'instant' });
  }, [s]);

  // 바늘 앉음(6 위 → 0 · 바늘 스프링) · 꺼짐 ↔ 켜짐 색은 두 겹 opacity(색을 움직이지 않는다 — REQ-434)
  const seat = useSharedValue(p.measuring ? 1 : 0);
  const lit = useSharedValue(p.measuring ? 1 : 0);
  useEffect(() => {
    animateTo(seat, p.measuring ? 1 : 0, transitionFor('needle', { reduced, prop: 'transform' }));
    animateTo(lit, p.measuring ? 1 : 0, transitionFor('plate', { reduced, prop: 'opacity' }));
  }, [p.measuring]);

  const shown = useRef(p.notice ?? null); // 사라지는 동안에도 글이 남게
  if (p.notice) shown.current = p.notice;
  const n = useSharedValue(p.notice ? 1 : 0);
  useEffect(() => {
    animateTo(n, p.notice ? 1 : 0, transitionFor('plate', { reduced, prop: 'opacity' }));
    if (p.notice) AccessibilityInfo.announceForAccessibility(p.notice);
  }, [p.notice]);

  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const needle = useAnimatedStyle(() => ({ transform: [{ translateY: -LIFT * (1 - seat.value) }] }));
  const needleOn = useAnimatedStyle(() => ({ opacity: lit.value }));
  const needleOff = useAnimatedStyle(() => ({ opacity: 1 - lit.value }));
  const lift = reduced ? 0 : LIFT; // 줄이기면 교대는 opacity만(언어 1.8 · REQ-435) — n이 opacity 전환이라 엇갈림을 같이 돌리면 미끄러진다
  const tape = useAnimatedStyle(() => ({ opacity: 1 - n.value, transform: [{ translateY: -lift * n.value }] }));
  const note = useAnimatedStyle(() => ({ opacity: n.value, transform: [{ translateY: lift * (1 - n.value) }] }));

  return (
    <View
      pointerEvents="none"
      style={{
        height: HEIGHT,
        marginTop: space[4],
        marginHorizontal: -space[4],
        borderTopWidth: HAIR,
        borderTopColor: color.line,
        overflow: 'hidden',
        borderBottomLeftRadius: radius.l,
        borderBottomRightRadius: radius.l,
      }}
    >
      <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, tape]}>
        <View style={{ position: 'absolute', left: 0, right: 0, top: STRIP_TOP + STRIP_H, height: HAIR, backgroundColor: color.line }} />
        {/* 원점 = 가운데 바늘 − 0.75 · 오늘 0초 자리에서 1초마다 −8. 분 칸은 (지금 분 − 1) × 480에 놓는다 — 둘의 합이 tapeWindow.shift */}
        <Animated.View style={[{ position: 'absolute', left: '50%', marginLeft: -0.75, top: STRIP_TOP, width: 0, height: STRIP_H }, strip]}>
          <View style={{ position: 'absolute', left: w.shift + s * SEC_PT, top: 0, width: STRIP_W, height: STRIP_H }}>
            <View style={[StyleSheet.absoluteFill, tapeTicks(scheme)]} />
            {w.blankLeft ? <View style={{ position: 'absolute', left: 0, top: 0, width: 479, height: STRIP_H, backgroundColor: color.bg2 }} /> : null}
            {w.labels.map((l) => (
              <View key={l.minute} style={{ position: 'absolute', left: l.x + 0.75 - LABEL_W / 2, top: STRIP_H + 3, width: LABEL_W, alignItems: 'center' }}>
                <Txt v="tick" numberOfLines={1} style={{ color: color.text2 }}>
                  {String(l.minute)}
                </Txt>
              </View>
            ))}
            {w.labels.filter((l) => l.goal).map((l) => (
              <View key={`g${l.minute}`} style={{ position: 'absolute', left: l.x - 0.75, bottom: 0, width: 3, height: 20, backgroundColor: color.signal }} />
            ))}
          </View>
        </Animated.View>
        <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: EDGE, backgroundImage: fade(scheme, 'left') }} />
        <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: EDGE, backgroundImage: fade(scheme, 'right') }} />
        <Animated.View style={[{ position: 'absolute', left: '50%', marginLeft: -2, top: 30, width: 4, height: 36 }, needle]}>
          <Animated.View style={[StyleSheet.absoluteFill, needleOff]}>
            <Needle tint={color.mark} />
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, needleOn]}>
            <Needle tint={color.signal} />
          </Animated.View>
        </Animated.View>
      </Animated.View>
      {/* 하우징 안 달성 알림(언어 1.7-13) — 가운데 · 15/22 500 ink · 앞에 체크 16 signal. 뜰 때 읽어 준다 */}
      <Animated.View
        accessibilityElementsHidden={!p.notice}
        importantForAccessibility={p.notice ? 'auto' : 'no-hide-descendants'}
        style={[StyleSheet.absoluteFill, { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[2], paddingHorizontal: space[4] }, note]}
      >
        {shown.current ? (
          <>
            <Icon name="checkmark" tint={color.signal} />
            <Txt v="aux" w={500} style={{ flexShrink: 1 }}>
              {shown.current}
            </Txt>
          </>
        ) : null}
      </Animated.View>
    </View>
  );
}
