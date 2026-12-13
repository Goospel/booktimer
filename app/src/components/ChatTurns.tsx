// 쪽지 채팅의 사람 쪽 부품(여백 채팅 설계 2026-12-13 §5.4 · 시안 23 ① · ⑤) — 옮긴 문장 블록 · 내 차례 · 올빼미가 고르는 중.
// 차례를 누르면 화면이 입력칸을 그 차례 고치기로 바꾼다(REQ-749). 움직임은 「고르는 중」 점의 opacity 하나뿐(REQ-731 · T-176) — 동작 줄이기면 멈춘다.
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { pulse, useReduced } from '../lib/animate';
import { turnA11y } from '../lib/chat';
import { color, layout, radius, space } from '../theme/tokens';
import { OwlPlate } from './OwlPlate';
import { Txt } from './ui';

/** 책에서 옮긴 문장 — 들여 12 · 1 mark 선 · 15/22. 누르면 고치기(200자). 책 없는 옛 쪽지의 출처 줄은 아래에 */
export function QuoteBlock(p: { quote: string; source: string | null; onPress: () => void; disabled: boolean }) {
  const empty = p.quote.trim() === '';
  return (
    <View style={{ gap: space[2] }}>
      <Txt v="foot" w={500} style={{ color: color.text2 }} accessible={false} importantForAccessibility="no">
        책에서 옮긴 문장
      </Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`책에서 옮긴 문장, ${empty ? '비어 있음' : p.quote}`}
        accessibilityHint="눌러서 고치기"
        disabled={p.disabled}
        onPress={p.onPress}
        style={({ pressed }) => [{ minHeight: layout.hit, justifyContent: 'center', paddingLeft: space[3], borderLeftWidth: 1, borderLeftColor: color.mark }, pressed && { backgroundColor: color.pressInk }]}
      >
        <Txt v="quote" style={empty ? { color: color.text2 } : undefined}>
          {empty ? '밑줄 그은 문장을 옮겨 보세요' : p.quote}
        </Txt>
      </Pressable>
      {p.source ? (
        <Txt v="foot" style={{ color: color.text2 }}>
          {p.source}
        </Txt>
      ) : null}
    </View>
  );
}

/** 내 차례 — bg2 종이 · 오른아래 모서리 2 · 왼쪽 44 들여 · 17/28. hit = 다음 올빼미 질문이 이어진 구간(밑줄) */
export function MineTurn(p: { label: string; text: string; hit: { start: number; end: number } | null; disabled: boolean; onPress: () => void }) {
  const a11y = turnA11y(p.label, p.text);
  const body = p.hit ? (
    <>
      {p.text.slice(0, p.hit.start)}
      <Txt v="body" style={{ textDecorationLine: 'underline', textDecorationColor: color.mark }}>
        {p.text.slice(p.hit.start, p.hit.end)}
      </Txt>
      {p.text.slice(p.hit.end)}
    </>
  ) : (
    p.text
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y.label}
      accessibilityHint={a11y.hint}
      disabled={p.disabled}
      onPress={p.onPress}
      style={({ pressed }) => [
        {
          marginLeft: 44,
          backgroundColor: color.bg2,
          borderTopLeftRadius: radius.l,
          borderTopRightRadius: radius.l,
          borderBottomRightRadius: 2,
          borderBottomLeftRadius: radius.l,
          paddingTop: 13,
          paddingHorizontal: space[4],
          paddingBottom: 15,
        },
        pressed && { opacity: 0.8 },
      ]}
    >
      <Txt v="body">{body}</Txt>
    </Pressable>
  );
}

function Dot({ delay, still }: { delay: number; still: boolean }) {
  const op = useSharedValue(still ? 0.6 : 0.25);
  useEffect(() => (still ? undefined : pulse(op, delay)), [still, delay, op]);
  const style = useAnimatedStyle(() => ({ opacity: op.value }));
  return <Animated.View style={[{ width: 6, height: 6, borderRadius: 3, backgroundColor: color.mark }, style]} />;
}

/** 올빼미가 질문을 고르는 중 — 판 32 + 점 셋(opacity만 · 동작 줄이기면 멈춤) */
export function Thinking() {
  const still = useReduced();
  return (
    <View accessible role="status" accessibilityLabel="올빼미가 질문을 고르는 중" style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <OwlPlate size={32} />
      <View style={{ flexDirection: 'row', gap: 5, paddingHorizontal: space[3], paddingVertical: space[3] }}>
        {[0, 180, 360].map((d) => (
          <Dot key={d} delay={d} still={still} />
        ))}
      </View>
    </View>
  );
}
