// 탭 화면 틀(언어 1.7-26 · 27 — 홈 · 서재 · 공부 · 설정이 같은 것을 쓴다). 머리 = 상태 바 아래 8 · 큰 제목(홈은 숨김).
// 위 오버레이(누름 0): 위 가장자리 71 페이드 + 내비 가림 115 + 가운데 내비 제목 17 600 — 둘의 opacity = 스크롤 30~46 선형(곡선 없음 ·
// 높이는 움직이지 않는다 — REQ-434). 탭 바 · 액세서리 몫 아래 여백은 시스템 안쪽 여백(contentInsetAdjustmentBehavior)이 진다 — 앱은 + 16만(U-271).
// 공부(U4): fill = 내용이 보이는 칸(그 화면의 안쪽 여백을 뺀 높이)을 채운다(측정 중 하우징 — REQ-464) · width · gutter = iPad 두 칸 묶음(REQ-457).
// 공부 전환(설계 2026-12-04): switchTo = 밀어 바꾸기를 단다(홈 'study' · 공부 층 'reading') · aside = 큰 제목 줄 오른쪽(홈의 첫 사용 안내).
// 공부 열림을 직접 듣는다 — 보이는 쪽만 맨 위로(scrollsToTop) · 보이는 쪽이 된 순간 큰 제목에 VoiceOver 초점(REQ-575 · 568).
import { useIsFocused } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, type TextInstance, useColorScheme, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SafeAreaProvider, useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';

import { studySwitch } from '../lib/studySwitch';
import { fade, fadeBottom } from '../theme/surfaces';
import { color, layout, space, type } from '../theme/tokens';
import { SwitchPan, useStudyOpen } from './StudySwitch';
import { readColumn, Txt, useStacked } from './ui';

/** 페이드 문자열(surfaces.fade)은 상태 바 47 기준으로 짜였다 — 다른 기기는 그 차이만큼 겹을 내리고 위를 바탕으로 채운다 */
const STATUS = 47;
/** 내비 제목이 나타나는 스크롤 구간(pt — 큰 제목이 접히는 자리) */
const NAV_FROM = 30;
const NAV_TO = 46;
/** iPad 공부 층의 큰 제목 자리(언어 3.10 · 시안 G-study-ipad 59) — 위쪽 탭 바가 덮여 없어도 홈과 같은 자리 */
const IPAD_TITLE_Y = 92;

/** 이 화면 뷰의 안쪽 여백(탭 바 · 액세서리 포함 — 루트 provider 값엔 없다)으로 잰 보이는 높이. 시스템 안쪽 여백(automatic)과 같은 값이라 채워도 스크롤이 생기지 않는다(U-260) */
function Visible({ onChange }: { onChange: (h: number) => void }) {
  const { top, bottom } = useSafeAreaInsets();
  const { height } = useSafeAreaFrame();
  useEffect(() => onChange(height - top - bottom), [height, top, bottom]);
  return null;
}

type Props = {
  title: string;
  hideTitle?: boolean;
  fill?: boolean;
  width?: number;
  gutter?: number;
  switchTo?: 'study' | 'reading';
  aside?: ReactNode;
  children: ReactNode;
};

/**
 * hideTitle = 큰 제목 · 스크롤 내비 제목을 그리지 않는다(홈 — 2026-12-12 사용자 결정). 제목은 VoiceOver 머리로만 남는다 — 공부 전환 동작 · 전환 뒤 초점이 거기 붙어 있다.
 * fill을 넘기는 화면(공부)만 보이는 높이를 잰다 · width = 내용 최대 폭(기본 readColumn 640) · gutter = 머리 좌우 */
export function TabScreen(p: Props) {
  // 끌기 감지기는 밖에서 감싼다 — 감지기 아래 첫 뷰 = 틀의 루트 View → 첫 자식 스크롤 뷰 사슬 그대로(D2 1-6 · T-280)
  return p.switchTo ? (
    <SwitchPan>
      <Frame {...p} />
    </SwitchPan>
  ) : (
    <Frame {...p} />
  );
}

function Frame(p: Props) {
  const [visible, setVisible] = useState(0);
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const stacked = useStacked();
  // 공부 층은 NativeTabs 밖이라 루트 값 = 그 화면의 안쪽 여백(상태 바 · 홈 표시줄)
  const { top, bottom } = useSafeAreaInsets();
  const shift = top - STATUS;
  // 공부 층(탭 바 · 액세서리 없음 — 시안 G-study · G-study-ipad)
  const layer = p.switchTo === 'reading';
  // shortcut: iPad 좁은 창(Slide Over · 좁은 분할 — 홈 탭 바가 아래로 가 홈 큰 제목이 92보다 위)에서도 92로 둔다 · 홈과 어긋나면(U-373 ③) 창 폭으로 가른다
  const lift = layer && Platform.OS === 'ios' && Platform.isPad ? Math.max(0, IPAD_TITLE_Y - space[2] - top) : 0;
  const y = useSharedValue(0);
  // automatic 안쪽 여백이라 쉬는 자리의 contentOffset.y가 −top이다 — 머리부터 잰 거리로 바꾼다(기기 U-271)
  const onScroll = useAnimatedScrollHandler({ onScroll: (e) => { y.value = e.contentOffset.y + top; } });
  // 큰 제목이 lift만큼 아래라 접힘도 그만큼 뒤
  const nav = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [NAV_FROM + lift, NAV_TO + lift], [0, 1], Extrapolation.CLAMP) }));

  // 이 화면이 보이는 쪽인가(공부 층 = 'reading' · 독서 탭 셋 = 그 밖). 독서 쪽은 선택된 탭 하나 · 공부 층은 (tabs)가 맨 위일 때 focused
  const open = useStudyOpen();
  const shown = p.switchTo === 'reading' ? open : !open;
  const focused = useIsFocused();
  const title = useRef<TextInstance>(null);
  const was = useRef(shown);
  useEffect(() => {
    if (shown && !was.current && focused && title.current) AccessibilityInfo.sendAccessibilityEvent(title.current, 'focus');
    was.current = shown;
  }, [shown]);

  const heading = (
    <Txt
      v="display"
      ref={title}
      style={p.hideTitle ? { color: 'transparent' } : undefined}
      accessibilityActions={p.switchTo ? [{ name: 'switch', label: p.switchTo === 'study' ? '공부로 전환' : '독서로 전환' }] : undefined}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'switch' && studySwitch.set(p.switchTo === 'study')}
    >
      {p.title}
    </Txt>
  );
  // collapsable={false}: 배경색만 있으면 Fabric이 자식을 부모로 끌어올려 첫 자식이 빈 View가 되고, 탭 바 최소화(onScrollDown) ·
  // 같은 탭 다시 누르면 맨 위로가 스크롤 뷰를 못 찾는다(D2 1-6 · react-native-screens 이슈 3954) — 「어차피 네이티브 뷰」라고 지우지 말 것
  return (
    <View collapsable={false} style={{ flex: 1, backgroundColor: color.bg }}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        scrollsToTop={shown}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[readColumn, { paddingBottom: space[4] }, !!p.width && { maxWidth: p.width }, p.fill && visible > 0 && { minHeight: visible }]}
      >
        {/* fill(측정 중 하우징)은 보이는 높이를 그대로 채우므로 머리가 길어진 만큼 하우징이 줄어 아래끝이 그대로다(G-study-ipad 293 · 407) */}
        <View style={{ paddingTop: space[2] + lift, paddingHorizontal: p.gutter ?? layout.gutter }}>
          {p.hideTitle ? (
            <>
              {/* 자리를 차지하지 않고(absolute) 누름을 막지 않는다 — opacity 0은 VoiceOver가 건너뛸 수 있어 글색만 투명 */}
              <View pointerEvents="none" style={{ position: 'absolute', top: space[2] + lift, left: p.gutter ?? layout.gutter }}>
                {heading}
              </View>
              {p.aside}
            </>
          ) : p.aside ? (
            // AX(큰 글자)면 aside가 아래 줄(시안 84 gap 12)
            <View style={stacked ? undefined : { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space[3] }}>
              {heading}
              {p.aside}
            </View>
          ) : (
            heading
          )}
        </View>
        {p.children}
      </Animated.ScrollView>
      {p.fill === undefined ? null : (
        <SafeAreaProvider pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Visible onChange={setVisible} />
        </SafeAreaProvider>
      )}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {shift > 0 ? <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: shift, backgroundColor: color.bg }} /> : null}
        <View style={{ position: 'absolute', top: shift, left: 0, right: 0, height: 71, backgroundImage: fade(scheme, 'top') }} />
        {p.hideTitle ? null : <Animated.View style={[{ position: 'absolute', top: shift, left: 0, right: 0, height: 115, backgroundImage: fade(scheme, 'nav') }, nav]} />}
        {p.hideTitle ? null : (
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
        )}
        {/* 공부 층 아래 가림(독서 탭 셋은 시스템 탭 바가 진다): 높이 = 아래 안전 자리 + 16 · 그 안전 자리만큼 투명 → 바탕(시안 G-study 63 · G-switch 74) */}
        {layer ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: bottom + space[4], backgroundImage: fadeBottom(scheme, bottom) }} /> : null}
      </View>
    </View>
  );
}
