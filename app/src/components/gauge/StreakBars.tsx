// 연속 표식(언어 1.7-11) — 막대 1.5×8 · 간격 2.5 · 지난 날 mark × min(연속, 12) · 오늘 막대(빈 line · 측정 중 signal · 채움 mark). 서재 목표 줄이 쓴다.
// 값은 goalProgress.streakBars 하나. 줄 글이 읽히니 막대는 읽히지 않는다(홈 머리 표식은 2026-12-12에 뺐다).
import { View } from 'react-native';

import { color } from '../../theme/tokens';

const BAR = { width: 1.5, height: 8 };
const TODAY = { empty: color.line, live: color.signal, filled: color.mark } as const;

export function StreakBars(p: { past: number; today: keyof typeof TODAY }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2.5, height: BAR.height }}>
      {Array.from({ length: p.past }, (_, i) => (
        <View key={i} style={[BAR, { backgroundColor: color.mark }]} />
      ))}
      <View style={[BAR, { backgroundColor: TODAY[p.today] }]} />
    </View>
  );
}
