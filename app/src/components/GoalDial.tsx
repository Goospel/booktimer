// 목표 시트 가로 눈금 다이얼(언어 3.5 · 1.9 · 계획 U5a) — 값 34/41 600 · 「지금 목표」 · 칸 72(작은 눈금 mark 1×8 · 가운데 ink 1×20 · 칸 이름) · 가운데 고정 바늘 ink 2×28 · 양 끝 56 마스크.
// MaskedView를 import하는 곳은 이 파일 하나다(계획 D14 — 유리 시트 위라 바탕색 덮개 대신 마스크 · 기기 U-276).
// 끌기 · 칸 탭 · VoiceOver 올리기/내리기로 고른다 — 칸이 바뀔 때만 selection. 손을 놓거나 칸을 누르면 450ms 뒤 onSettle(화면이 확정 → 닫힘).
import MaskedViewClass from '@react-native-masked-view/masked-view';
import { type ComponentType, type ReactElement, useEffect, useRef, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, type ScrollViewInstance, useColorScheme, View, type ViewProps } from 'react-native';

import { DIAL_CELL, dialIndex, dialOffset, startIndex } from '../lib/goalDial';
import { haptic, kindOf } from '../lib/haptics';
import { dialMask, dialTicks } from '../theme/surfaces';
import { color, layout, space } from '../theme/tokens';
import { Txt } from './ui';

const SETTLE_MS = 450;
// 0.3.2의 타입은 옛 @types/react 꼴(NativeMethods 생성자와 교차)이라 지금 JSX가 컴포넌트로 받지 않는다 — 실제 props 꼴로 한 번만 좁힌다
const MaskedView = MaskedViewClass as unknown as ComponentType<ViewProps & { maskElement: ReactElement }>;

export function GoalDial(p: {
  choices: { seconds: number; title: string; meta?: string }[];
  current: number;
  onChange: (seconds: number) => void;
  onSettle: () => void;
}) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const n = p.choices.length;
  const [idx, setIdx] = useState(() => startIndex(p.choices.map((c) => c.seconds), p.current));
  const at = useRef(idx);
  const first = useRef(dialOffset(idx, DIAL_CELL)).current; // contentOffset은 처음 값만 — 바뀌면 끄는 도중에 띠가 튄다
  const user = useRef(false); // 손으로 끄는 중 · 그 관성 — 코드가 굴리는 스크롤(칸 탭 · VoiceOver)은 지나가는 칸을 세지 않는다
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scroll = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const go = (i: number) => {
    if (i === at.current) return;
    at.current = i;
    setIdx(i);
    haptic(kindOf('goalDial'));
    p.onChange(p.choices[i].seconds);
  };
  const settle = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(p.onSettle, SETTLE_MS);
  };
  const jump = (i: number, close: boolean) => {
    user.current = false;
    go(i);
    // 목록 밖 목표(웹 25분)는 가장 가까운 칸에서 시작한다 — 그 칸을 눌러도 go가 같은 칸이라 넘기므로 여기서 확정한다
    if (close && p.choices[i].seconds !== p.current) p.onChange(p.choices[i].seconds);
    scroll.current?.scrollTo({ x: dialOffset(i, DIAL_CELL), animated: true });
    if (close) settle();
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (user.current) go(dialIndex(e.nativeEvent.contentOffset.x, DIAL_CELL, n));
  };
  const choice = p.choices[idx];

  return (
    <View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ marginTop: space[4] }}>
        <Txt v="display" style={{ textAlign: 'center', fontVariant: ['tabular-nums'] }}>
          {choice.title}
        </Txt>
        <Txt v="foot" style={{ textAlign: 'center', color: color.text2, minHeight: 18 }}>
          {choice.meta ?? ''}
        </Txt>
      </View>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="하루 목표"
        accessibilityValue={{ text: choice.meta ? `${choice.title}, ${choice.meta}` : choice.title }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => jump(Math.min(n - 1, Math.max(0, at.current + (e.nativeEvent.actionName === 'increment' ? 1 : -1))), false)}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ height: DIAL_CELL, marginTop: space[4], marginHorizontal: -layout.gutter }}
      >
        {width > 0 ? (
          <MaskedView style={{ flex: 1 }} maskElement={<View style={{ flex: 1, backgroundImage: dialMask(width) }} />}>
            <ScrollView
              ref={scroll}
              horizontal
              scrollsToTop={false}
              showsHorizontalScrollIndicator={false}
              snapToInterval={DIAL_CELL}
              decelerationRate="fast"
              contentOffset={{ x: first, y: 0 }}
              contentContainerStyle={{ paddingHorizontal: width / 2 - DIAL_CELL / 2 }}
              scrollEventThrottle={16}
              onScroll={onScroll}
              onScrollBeginDrag={() => {
                user.current = true;
                clearTimeout(timer.current);
              }}
              onScrollEndDrag={settle}
              onMomentumScrollBegin={() => clearTimeout(timer.current)}
              onMomentumScrollEnd={() => {
                if (user.current) settle();
              }}
            >
              {p.choices.map((c, i) => (
                <Pressable key={c.seconds} onPress={() => jump(i, true)} style={[{ width: DIAL_CELL, height: DIAL_CELL }, dialTicks(scheme)]}>
                  <View style={{ position: 'absolute', left: DIAL_CELL / 2 - 0.5, top: 0, width: 1, height: 20, backgroundColor: color.ink }} />
                  {/* 칸 이름은 칸보다 넓을 수 있다(「1시간 30분」) — 이웃 칸 쪽으로 12씩 넘쳐 한 줄. 계기 글이라 큰 글자를 따르지 않는다(값은 위 34가 진다) */}
                  <Txt
                    v="foot"
                    w={i === idx ? 600 : undefined}
                    numberOfLines={1}
                    maxFontSizeMultiplier={1}
                    style={{ position: 'absolute', left: -space[3], right: -space[3], top: 30, textAlign: 'center', color: i === idx ? color.ink : color.text2 }}
                  >
                    {c.title}
                  </Txt>
                </Pressable>
              ))}
            </ScrollView>
          </MaskedView>
        ) : null}
        <View pointerEvents="none" style={{ position: 'absolute', left: width / 2 - 1, top: 0, width: 2, height: 28, backgroundColor: color.ink }} />
      </View>
    </View>
  );
}
