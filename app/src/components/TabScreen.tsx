// 탭 화면 틀(언어 1.7-26 · 27 — 홈 · 서재 · 공부 · 설정이 같은 것을 쓴다). 머리 = 상태 바 아래 8 · (선택 줄) · 큰 제목.
// 위 오버레이(누름 0): 위 가장자리 71 페이드 + 내비 가림 115 + 가운데 내비 제목 17 600 — 둘의 opacity = 스크롤 30~46 선형(곡선 없음 ·
// 높이는 움직이지 않는다 — REQ-434). 탭 바 · 액세서리 몫 아래 여백은 시스템 안쪽 여백(contentInsetAdjustmentBehavior)이 진다 — 앱은 + 16만(U-271).
import type { ReactNode } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fade } from '../theme/surfaces';
import { color, layout, space, type } from '../theme/tokens';
import { readColumn, Txt } from './ui';

/** 페이드 문자열(surfaces.fade)은 상태 바 47 기준으로 짜였다 — 다른 기기는 그 차이만큼 겹을 내리고 위를 바탕으로 채운다 */
const STATUS = 47;
/** 내비 제목이 나타나는 스크롤 구간(pt — 큰 제목이 접히는 자리) */
const NAV_FROM = 30;
const NAV_TO = 46;

/** line = 큰 제목 위 한 줄(홈의 날짜 · 연속) — 없으면 제목만 */
export function TabScreen(p: { title: string; line?: ReactNode; children: ReactNode }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const top = useSafeAreaInsets().top;
  const shift = top - STATUS;
  const y = useSharedValue(0);
  // automatic 안쪽 여백이라 쉬는 자리의 contentOffset.y가 −top이다 — 머리부터 잰 거리로 바꾼다(기기 U-271)
  const onScroll = useAnimatedScrollHandler({ onScroll: (e) => { y.value = e.contentOffset.y + top; } });
  const nav = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [NAV_FROM, NAV_TO], [0, 1], Extrapolation.CLAMP) }));
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[readColumn, { paddingBottom: space[4] }]}
      >
        <View style={{ paddingTop: space[2], paddingHorizontal: layout.gutter }}>
          {p.line}
          <Txt v="display">{p.title}</Txt>
        </View>
        {p.children}
      </Animated.ScrollView>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {shift > 0 ? <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: shift, backgroundColor: color.bg }} /> : null}
        <View style={{ position: 'absolute', top: shift, left: 0, right: 0, height: 71, backgroundImage: fade(scheme, 'top') }} />
        <Animated.View style={[{ position: 'absolute', top: shift, left: 0, right: 0, height: 115, backgroundImage: fade(scheme, 'nav') }, nav]} />
        <Animated.View
          style={[{ position: 'absolute', top, left: 80, right: 80, height: layout.hit, alignItems: 'center', justifyContent: 'center' }, nav]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {/* 큰 제목과 같은 글 — VoiceOver는 큰 제목(머리 역할)만 읽는다 */}
          <Txt v="row" w={600} numberOfLines={1} maxFontSizeMultiplier={type.display.maxScale}>
            {p.title}
          </Txt>
        </Animated.View>
      </View>
    </View>
  );
}
