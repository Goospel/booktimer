// 연속 표식(언어 1.7-11) — 막대 1.5×8 · 간격 2.5 · 지난 날 mark × min(연속, 12) · 오늘 막대(빈 line · 측정 중 signal · 채움 mark). 홈 · 서재가 함께 쓴다.
// 값은 goalProgress.streakBars 하나. 홈은 숫자 글(text)을 넘겨 + 8 + 13/18 ink · VoiceOver 한 요소 「목표 연속 12일째」, 서재는 줄 글이 읽히니 막대만(읽히지 않는다).
import { View } from 'react-native';

import { color, space } from '../../theme/tokens';
import { Txt } from '../ui';

const BAR = { width: 1.5, height: 8 };
const TODAY = { empty: color.line, live: color.signal, filled: color.mark } as const;

export function StreakBars(p: { past: number; today: keyof typeof TODAY; text?: string }) {
  const bars = (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2.5, height: BAR.height }}>
      {Array.from({ length: p.past }, (_, i) => (
        <View key={i} style={[BAR, { backgroundColor: color.mark }]} />
      ))}
      <View style={[BAR, { backgroundColor: TODAY[p.today] }]} />
    </View>
  );
  if (!p.text) return bars;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`목표 연속 ${p.text}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      {bars}
      <Txt v="foot" accessible={false}>
        {p.text}
      </Txt>
    </View>
  );
}
