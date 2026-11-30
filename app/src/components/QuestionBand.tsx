// 질문 띠(언어 3.4-2 · 1.11 M1 · M7 · 대안 b 쓰는 띠). 머리 바로 아래 · 끝에서 끝.
// 판 겹(bg2 + 위아래 0.5 line)은 받은 질문 ∨ 기다림일 때만 깔린다(REQ-458 — 화면이 writeMode().pane으로 넘긴다) · 바뀔 때 판 스프링 opacity.
// 글 겹: 안내 캡션(판 0 — 위 12) · 안내 + 갈매기 · 기다림 · 고른 질문(112) · 쓰는 띠(68 — 키보드 ∧ 고른 질문). 큰 글자면 내용에 맞춰 자란다.
// 질문 글자는 고를 수 없다(RN Text 기본 — 선택 · 복사 0, REQ-47 소스 가드). 쓰는 띠에도 「AI 질문」 배지(REQ-461).
import { type ReactNode, useEffect, useRef } from 'react';
import { ActivityIndicator, type LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { animateTo, useReduced } from '../lib/animate';
import { liftOf } from '../lib/writeMode';
import { transitionFor } from '../lib/motion';
import { color, layout, space } from '../theme/tokens';
import { Icon } from './Icon';
import { AiBadge, readColumn, Txt } from './ui';

const HAIR = 0.5;
const FULL_H = 112;
const COMPACT_H = 68;

/** 새 글 겹이 들어올 때 판 스프링 opacity(고른 질문은 아래 8에서 올라온다) — 움직이는 값은 opacity · transform만(REQ-434) */
function Layer(p: { children: ReactNode; rise?: boolean; style?: object }) {
  const reduced = useReduced();
  const o = useSharedValue(0);
  const y = useSharedValue(p.rise && !reduced ? 8 : 0);
  useEffect(() => {
    animateTo(o, 1, transitionFor('plate', { reduced, prop: 'opacity' }));
    animateTo(y, 0, transitionFor('plate', { reduced, prop: 'transform' }));
  }, [o, y, reduced]);
  const s = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ translateY: y.value }] }));
  return <Animated.View style={[p.style, s]}>{p.children}</Animated.View>;
}

const chevron = <Icon name="chevron.right" tint={color.text2} />;

/** 쓰는 띠 — [배지] 8 [질문 15/22 500 두 줄] 12 [갈매기] · 「지금 답하는 질문」 줄은 없다(라벨에는 있다) */
function Compact(p: { question: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[3] }}>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: space[2] }}>
        <View style={{ marginTop: 1 }}>
          <AiBadge />
        </View>
        <Txt v="aux" w={500} numberOfLines={2} style={{ flex: 1 }}>
          {p.question}
        </Txt>
      </View>
      {chevron}
    </View>
  );
}

export function QuestionBand(p: {
  question: string | null;
  hint: string;
  waiting: string | null;
  onPress?: () => void;
  pane: boolean;
  compact: boolean;
  /** 판 0일 때 원고를 안내 캡션 아래 16으로 끌어올릴 거리(띠 높이 − 캡션 아래끝 — 기본 글자 78). 큰 글자에서도 캡션과 겹치지 않게 잰다 */
  onLift?: (n: number) => void;
}) {
  const reduced = useReduced();
  const pane = useSharedValue(p.pane ? 1 : 0);
  useEffect(() => {
    animateTo(pane, p.pane ? 1 : 0, transitionFor('plate', { reduced, prop: 'opacity' }));
  }, [p.pane, reduced, pane]);
  const paneStyle = useAnimatedStyle(() => ({ opacity: pane.value }));

  const caption = !p.pane && !p.question && !p.waiting;
  const box = useRef({ band: 0, captionY: 0, captionH: 0 });
  const lift = () => {
    const n = liftOf(box.current.band, box.current.captionY, box.current.captionH);
    if (n !== null) p.onLift?.(n);
  };
  const onBand = (e: LayoutChangeEvent) => {
    box.current.band = e.nativeEvent.layout.height;
    lift();
  };
  const onCaption = (e: LayoutChangeEvent) => {
    box.current.captionY = e.nativeEvent.layout.y;
    box.current.captionH = e.nativeEvent.layout.height;
    lift();
  };

  const spinner = <ActivityIndicator size="small" color={color.text2} />;
  // 겹마다 key — 바뀌면 새 겹이 판 스프링으로 들어온다
  const content = caption ? (
    <Layer key="caption" style={{ paddingTop: space[3] }}>
      <View onLayout={onCaption}>
        <Txt v="aux" style={{ color: color.text2 }}>
          {p.hint}
        </Txt>
      </View>
    </Layer>
  ) : p.question && p.compact ? (
    <Layer key="compact">
      <Compact question={p.question} />
    </Layer>
  ) : p.question ? (
    <Layer key="pick" rise style={{ gap: space[2], paddingVertical: space[4] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <AiBadge />
        {p.waiting ? spinner : null}
        <Txt v="foot" style={{ color: color.text2, flex: 1 }}>
          {p.waiting ?? '지금 답하는 질문'}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
        <Txt v="question" numberOfLines={2} style={{ flex: 1 }}>
          {p.question}
        </Txt>
        {chevron}
      </View>
    </Layer>
  ) : (
    <Layer key={p.waiting ? 'wait' : 'hint'} style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[4] }}>
      {p.waiting ? spinner : null}
      <Txt v="aux" style={{ color: color.text2, flex: 1 }}>
        {p.waiting ?? p.hint}
      </Txt>
      {p.onPress ? chevron : null}
    </Layer>
  );

  // 판 · 누름 덮개는 끝에서 끝, 글은 안쪽 단(readColumn + gutter — iPad 640, REQ-104)
  const band = { minHeight: p.compact && p.question ? COMPACT_H : FULL_H, justifyContent: caption ? 'flex-start' : 'center' } as const;
  const inner = (pressed: boolean) => (
    <>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: color.bg2, borderTopWidth: HAIR, borderBottomWidth: HAIR, borderColor: color.line }, paneStyle]}
      />
      {pressed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color.pressInk }]} /> : null}
      <View style={[readColumn, { paddingHorizontal: layout.gutter }]}>{content}</View>
    </>
  );
  if (!p.onPress) {
    return (
      <View onLayout={onBand} style={band}>
        {inner(false)}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.question ? `AI 질문: ${p.question}. 지금 답하는 질문` : (p.waiting ?? p.hint)}
      accessibilityHint="받은 질문 목록을 열어요"
      onPress={p.onPress}
      onLayout={onBand}
      style={band}
    >
      {({ pressed }) => inner(pressed)}
    </Pressable>
  );
}
