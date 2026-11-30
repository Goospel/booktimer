// 눈금 테이프(언어 1.7-7 · 1.7-8) — 하우징 3행: 높이 96 · 안쪽 폭 꽉(좌우 −16) · 위 hairline · 1초 = 8pt · 바닥선(위끝에서 66) · 분 숫자 Mono 13/16 text2(바닥선 아래 3) ·
// 0분 왼쪽은 비운다 · 목표 눈금 signal 3×20(측정 중 · 창 안) · 양 끝 56 = bg2 → 투명 덮개 · 바늘(꺼짐 mark · 켜짐 signal · 측정 전엔 6 위).
// 판독 글은 없다(REQ-449 — 세 번째 시계 0). 이 PR에선 오늘 누적 자리에 서 있다 — 1초 굴림 · 바늘 앉음은 U3b. 그림이라 VoiceOver는 건너뛴다.
import { StyleSheet, useColorScheme, View } from 'react-native';

import { tapeWindow } from '../../lib/gauge';
import { fade, tapeTicks } from '../../theme/surfaces';
import { color, radius, space } from '../../theme/tokens';
import { Txt } from '../ui';

const HAIR = 0.5;
const HEIGHT = 96;
const STRIP_TOP = 12;
const STRIP_H = 54; // 바닥선 = STRIP_TOP + STRIP_H = 66
const STRIP_W = 4 * 480; // 지금 분 −1 ~ +2
const LABEL_W = 64; // 세 자리 분(최대 370)이 큰 글자 2배에서도 한 줄
const EDGE = 56;

export function Tape(p: { todaySeconds: number; goal: number; measuring: boolean }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const w = tapeWindow(p.todaySeconds, p.goal, p.measuring);
  const needle = p.measuring ? color.signal : color.mark;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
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
      <View style={{ position: 'absolute', left: 0, right: 0, top: STRIP_TOP + STRIP_H, height: HAIR, backgroundColor: color.line }} />
      {/* 띠 왼쪽 끝 = 가운데 바늘 − 0.75(1분 눈금 1.5의 가운데가 바늘에 선다) · shift가 지금 자리로 옮긴다 */}
      <View style={{ position: 'absolute', left: '50%', marginLeft: -0.75, top: STRIP_TOP, width: STRIP_W, height: STRIP_H, transform: [{ translateX: w.shift }] }}>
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
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: EDGE, backgroundImage: fade(scheme, 'left') }} />
      <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: EDGE, backgroundImage: fade(scheme, 'right') }} />
      <View style={{ position: 'absolute', left: '50%', marginLeft: -2, top: 30, width: 4, height: 36, transform: [{ translateY: p.measuring ? 0 : -6 }] }}>
        <View style={{ position: 'absolute', left: -2, top: 0, width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderTopWidth: 5, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: needle }} />
        <View style={{ position: 'absolute', left: 1, top: 4, bottom: 0, width: 2, backgroundColor: needle }} />
      </View>
    </View>
  );
}
