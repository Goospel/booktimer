// 하우징(언어 1.7-1) — 계기 하나의 틀만: 면 bg2 · 0.5 line · r12 · 그림자 1 · 안쪽 16 16 0 · 면 누르기 = onPress(홈은 서재 탭 · 공부는 없다).
// fill = 남는 높이를 채운다(공부 측정 중 — REQ-464).
// 제목 줄 · 작은 글 · 키 · 판독값은 화면이 children으로 넘긴다 — 그 줄들의 계약 needle(WIRES)이 화면 파일에 있어야 한다(계획 7.3).
// 바깥 그림자가 잘리지 않게 이 틀은 overflow를 쓰지 않는다 — 넘치는 테이프 띠는 Tape가 스스로 자른다.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, useColorScheme, View } from 'react-native';

import { shadow } from '../../theme/surfaces';
import { color, radius, space } from '../../theme/tokens';

export function Housing(p: { onPress?: () => void; fill?: boolean; children: ReactNode }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return (
    <Pressable
      accessible={false}
      onPress={p.onPress}
      disabled={!p.onPress}
      style={{
        flexGrow: p.fill ? 1 : 0,
        backgroundColor: color.bg2,
        borderWidth: 0.5,
        borderColor: color.line,
        borderRadius: radius.l,
        paddingTop: space[4],
        paddingHorizontal: space[4],
        boxShadow: shadow(scheme, 'housing'),
      }}
    >
      {({ pressed }) => (
        <>
          {p.children}
          {/* 눌림 덮개 ink 6%(언어 1.2.2) — 위에 얹어 면 전체가 한 번에 어두워진다 */}
          {pressed ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius.l, backgroundColor: color.pressInk }]} /> : null}
        </>
      )}
    </Pressable>
  );
}
