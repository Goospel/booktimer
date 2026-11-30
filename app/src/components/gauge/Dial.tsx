// 목표 다이얼(언어 1.7-6) — 72 · 고리 r34 · 굵기 4 · 6칸(칸 52° + 틈 8° · 12시부터 시계 방향) · 찬 칸 ink · 빈 칸 line · 지금 차는 칸 signal(측정 중) ·
// 12시 지시 눈금 1.5×8 ink · 가운데는 비운다(REQ-449 — 오늘 시간은 작은 글이 진다).
// U3b: 칸 색은 겹 opacity 300ms(빈 칸 위에 ink · signal 겹 — 색을 움직이지 않는다, REQ-434) · 새 칸이 차면(kick이 바뀌면) 지시 눈금이 14° 딸깍 → 바늘 스프링으로 되돌림.
// 줄이기면 지시는 서고 칸 색은 150ms linear. 햅틱은 화면이 낸다(tickHaptic — 한 순간 하나).
import { useEffect, useRef } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { animateTo, useReduced } from '../../lib/animate';
import { durationLabel } from '../../lib/format';
import type { DialSegment } from '../../lib/gauge';
import { transitionFor } from '../../lib/motion';
import { color, palette } from '../../theme/tokens';

const SIZE = 72;
const R = 34;
const C = SIZE / 2;
const STROKE = 4;
const KICK_DEG = 14;
const SEG_FADE_MS = 300; // 다이얼 칸 색(언어 1.8 짧은 전환)

/** i번째 칸의 호 — 12시에서 i × 60 + 4° ~ + 56°(svg는 DynamicColorIOS를 받지 않아 색은 palette[scheme]) */
function arc(i: number): string {
  const at = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(C + R * Math.sin(a)).toFixed(3)} ${(C - R * Math.cos(a)).toFixed(3)}`;
  };
  return `M ${at(i * 60 + 4)} A ${R} ${R} 0 0 1 ${at(i * 60 + 56)}`;
}

/** 칸 하나의 겹 — 처음 그릴 때는 그 자리 그대로, 바뀌면 opacity로 */
function Layer({ i, on, stroke }: { i: number; on: boolean; stroke: string }) {
  const reduced = useReduced();
  const op = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    animateTo(op, on ? 1 : 0, { type: 'timing', duration: reduced ? 150 : SEG_FADE_MS, easing: 'linear' });
  }, [on]);
  const style = useAnimatedStyle(() => ({ opacity: op.value }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Svg width={SIZE} height={SIZE}>
        <Path d={arc(i)} fill="none" strokeWidth={STROKE} stroke={stroke} />
      </Svg>
    </Animated.View>
  );
}

export function Dial(p: { segments: DialSegment[]; todaySeconds: number; goal: number; kick?: number }) {
  const tone = palette[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const reduced = useReduced();
  const turn = useSharedValue(0);
  const seen = useRef(p.kick);
  useEffect(() => {
    if (p.kick === seen.current) return; // 처음 그릴 때는 딸깍하지 않는다
    seen.current = p.kick;
    if (reduced) return;
    turn.value = KICK_DEG;
    animateTo(turn, 0, transitionFor('needle', { reduced, prop: 'transform' }));
  }, [p.kick]);
  const tick = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`오늘 ${durationLabel(p.todaySeconds)}, 목표 ${durationLabel(p.goal)}`}
      style={{ width: SIZE, height: SIZE }}
    >
      <Svg width={SIZE} height={SIZE}>
        {p.segments.map((_, i) => (
          <Path key={i} d={arc(i)} fill="none" strokeWidth={STROKE} stroke={tone.line} />
        ))}
      </Svg>
      {p.segments.map((g, i) => (
        <Layer key={`i${i}`} i={i} on={g.fill === 'ink'} stroke={tone.ink} />
      ))}
      {p.segments.map((g, i) => (
        <Layer key={`s${i}`} i={i} on={g.signal} stroke={tone.signal} />
      ))}
      {/* 지시 눈금은 다이얼 가운데를 축으로 돈다 — 72 칸째 돌린다 */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, tick]}>
        <View style={{ position: 'absolute', left: C - 0.75, top: -1, width: 1.5, height: 8, backgroundColor: color.ink }} />
      </Animated.View>
    </View>
  );
}
