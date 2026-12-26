// 쪽지 채팅의 사람 쪽 부품(여백 채팅 설계 2026-12-13 §5.4 · 시안 23 ① · ⑤) — 옮긴 문장 블록 · 내 차례 · 올빼미가 고르는 중.
// 내 차례를 누르면 이어 쓰기(입력칸 끝으로 — REQ-752) · 길게 누르면 화면이 입력칸을 그 차례 고치기로 바꾼다(REQ-753 · 749). 움직임은 「고르는 중」 점의 opacity 하나뿐(REQ-731 · T-176) — 동작 줄이기면 멈춘다.
import { useEffect } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { pulse, useReduced } from '../lib/animate';
import { turnA11y } from '../lib/chat';
import { color, layout, radius, space } from '../theme/tokens';
import { OwlPlate } from './OwlPlate';
import { AiBadge, Txt } from './ui';

// 시안 23의 비움은 화면 끝 기준(내 차례 왼쪽 44 · 올빼미 오른쪽 56) — 목록이 gutter 20 안쪽이라 그만큼 뺀다. 큰 글자(시안 6-4)는 화면 끝 20 = 0
// shortcut: 시안 6-4는 2배만 그렸다 — 문턱 1.5는 임의, U-494 기기 확인에서 정한다
const BIG = 1.5;
export const mineLeft = (fontScale: number) => (fontScale >= BIG ? 0 : 44 - layout.gutter);
export const owlRight = (fontScale: number) => (fontScale >= BIG ? 0 : 56 - layout.gutter);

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

/** 내 차례 — bg2 종이 · 오른아래 모서리 2 · 화면 끝에서 왼쪽 44 들여(mineLeft) · 17/28. hit = 다음 올빼미 질문이 이어진 구간(밑줄).
 *  누르기 = 이어 쓰기(onPress) · 길게 누르기와 VoiceOver 작업 「고치기」 = onEdit(NoteRow의 「지우기」와 같은 꼴) · 기다리는 중엔 셋 다 없다 */
export function MineTurn(p: { label: string; text: string; hit: { start: number; end: number } | null; disabled: boolean; onPress: () => void; onEdit: () => void }) {
  const a11y = turnA11y(p.label, p.text);
  const left = mineLeft(useWindowDimensions().fontScale);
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
      accessibilityActions={p.disabled ? undefined : [{ name: 'edit', label: '고치기' }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'edit' && p.onEdit()}
      disabled={p.disabled}
      onPress={p.onPress}
      onLongPress={p.onEdit}
      style={({ pressed }) => [
        {
          marginLeft: left,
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
  useEffect(() => {
    if (!still) return pulse(op, delay);
    op.value = 0.6; // 도중에 동작 줄이기가 켜져도 앞 효과 정리(cancelAnimation)가 먼저 돈다 — 셋이 같은 값에서 멈춘다
    return undefined;
  }, [still, delay, op]);
  const style = useAnimatedStyle(() => ({ opacity: op.value }));
  return <Animated.View style={[{ width: 6, height: 6, borderRadius: 3, backgroundColor: color.text2 }, style]} />;
}

/** 올빼미가 질문을 고르는 중(시안 23 .think) — 판 32 · 「올빼미」 이름 줄 · 외곽선 말풍선 안 점 셋(opacity만 · 동작 줄이기면 멈춤) */
export function Thinking() {
  const still = useReduced();
  return (
    <View accessible role="status" accessibilityLabel="올빼미가 질문을 고르는 중" style={{ flexDirection: 'row', gap: space[2], marginRight: owlRight(useWindowDimensions().fontScale) }}>
      <OwlPlate size={32} />
      <View style={{ gap: space[2], alignItems: 'flex-start' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 32 }}>
          <Txt v="foot" w={600}>
            올빼미
          </Txt>
          <AiBadge short />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 48, paddingHorizontal: space[4], borderWidth: 1, borderColor: color.mark, borderTopLeftRadius: 2, borderTopRightRadius: radius.l, borderBottomRightRadius: radius.l, borderBottomLeftRadius: radius.l }}>
          {[0, 150, 300].map((d) => (
            <Dot key={d} delay={d} still={still} />
          ))}
        </View>
      </View>
    </View>
  );
}
