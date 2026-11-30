// 인용만 있는 쪽지의 띠(C2 · REQ-225 — F1 사양 §4.4-3). 옮긴 문장 칸과 생각 칸 사이 흐름 안에 있다(덮지 않음).
// 띠 전체가 누르는 곳 하나 — 누를 때만 ASK를 부른다(보이는 조건은 lib/quoteOnlyBand가 정한다). 재료 = 판(bg2 · r8 · 0.5 line — 언어 1.6 「판은 평면」) · 애니메이션 없음.
import { Pressable } from 'react-native';

import { color, layout, radius, space } from '../theme/tokens';
import { Icon } from './Icon';
import { Txt } from './ui';

export function QuoteOnlyBand(p: { onPress: () => void; busy: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="이 문장에서 무엇이 남았나요? 질문 받기"
      accessibilityHint="AI에게 질문을 받아요"
      accessibilityState={{ disabled: p.busy, busy: p.busy }}
      disabled={p.busy}
      onPress={p.onPress}
      style={({ pressed }) => [
        {
          minHeight: layout.hit,
          backgroundColor: color.bg2,
          borderRadius: radius.m,
          borderWidth: 0.5,
          borderColor: color.line,
          paddingVertical: space[3],
          paddingHorizontal: space[4],
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[2],
        },
        pressed && { backgroundColor: color.pressInk },
        p.busy && { opacity: 0.4 },
      ]}
    >
      <Txt v="aux" style={{ flex: 1 }}>
        이 문장에서 무엇이 남았나요?
      </Txt>
      <Txt v="key">질문 받기</Txt>
      <Icon name="chevron.right" tint={color.text2} />
    </Pressable>
  );
}
