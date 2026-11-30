// 목표 다이얼(언어 1.7-6) — 72 · 고리 r34 · 굵기 4 · 6칸(칸 52° + 틈 8° · 12시부터 시계 방향) · 찬 칸 ink · 빈 칸 line · 지금 차는 칸 signal(측정 중) ·
// 12시 지시 눈금 1.5×8 ink · 가운데는 비운다(REQ-449 — 오늘 시간은 작은 글이 진다). 칸 색 교대 · 지시 딸깍은 U3b.
import { useColorScheme, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { durationLabel } from '../../lib/format';
import type { DialSegment } from '../../lib/gauge';
import { color, palette } from '../../theme/tokens';

const SIZE = 72;
const R = 34;
const C = SIZE / 2;
const STROKE = 4;

/** i번째 칸의 호 — 12시에서 i × 60 + 4° ~ + 56°(svg는 DynamicColorIOS를 받지 않아 색은 palette[scheme]) */
function arc(i: number): string {
  const at = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(C + R * Math.sin(a)).toFixed(3)} ${(C - R * Math.cos(a)).toFixed(3)}`;
  };
  return `M ${at(i * 60 + 4)} A ${R} ${R} 0 0 1 ${at(i * 60 + 56)}`;
}

export function Dial(p: { segments: DialSegment[]; todaySeconds: number; goal: number }) {
  const tone = palette[useColorScheme() === 'dark' ? 'dark' : 'light'];
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`오늘 ${durationLabel(p.todaySeconds)}, 목표 ${durationLabel(p.goal)}`}
      style={{ width: SIZE, height: SIZE }}
    >
      <Svg width={SIZE} height={SIZE}>
        {p.segments.map((g, i) => (
          <Path key={i} d={arc(i)} fill="none" strokeWidth={STROKE} stroke={g.signal ? tone.signal : g.fill === 'ink' ? tone.ink : tone.line} />
        ))}
      </Svg>
      <View pointerEvents="none" style={{ position: 'absolute', left: C - 0.75, top: -1, width: 1.5, height: 8, backgroundColor: color.ink }} />
    </View>
  );
}
