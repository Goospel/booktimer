// 연속 표식(언어 1.7-11) — 홈 머리 날짜 줄 오른쪽: 막대 1.5×8 · 간격 2.5 · 지난 날 mark × min(연속, 12) · 오늘 막대(빈 line · 측정 중 signal · 채움 mark) + 8 + 숫자 13/18 ink.
// 그리는 조건 · 값은 lib streakBars(goalParts().streak — 없으면 칸째 없다). VoiceOver는 한 요소 「목표 연속 12일째」
import { View } from 'react-native';

import { color, space } from '../../theme/tokens';
import { Txt } from '../ui';

const BAR = { width: 1.5, height: 8 };
const TODAY = { empty: color.line, signal: color.signal, filled: color.mark } as const;

export function StreakBars(p: { past: number; today: keyof typeof TODAY; text: string }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`목표 연속 ${p.text}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2.5, height: BAR.height }}>
        {Array.from({ length: p.past }, (_, i) => (
          <View key={i} style={[BAR, { backgroundColor: color.mark }]} />
        ))}
        <View style={[BAR, { backgroundColor: TODAY[p.today] }]} />
      </View>
      <Txt v="foot" accessible={false}>
        {p.text}
      </Txt>
    </View>
  );
}
