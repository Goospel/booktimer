// 올빼미 각인 판(언어 1.7-25) — 정사각 · r12 · 그림자 1 · 판 = ink · 실루엣 = 라이트 bg2 / 다크 bg. 로그인 88 · 책 화면 빈 여백 56.
// 그림은 투명 바탕 splash-owl.png 하나를 tintColor로 칠한다(새 그림 0). 꾸밈 그림이라 읽히지 않는다(뜻은 옆 글이 진다).
import { Image, useColorScheme, View } from 'react-native';

import { shadow } from '../theme/surfaces';
import { color, radius } from '../theme/tokens';

export function OwlPlate({ size }: { size: 56 | 88 }) {
  const dark = useColorScheme() === 'dark';
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: radius.l, backgroundColor: color.ink, boxShadow: shadow(dark ? 'dark' : 'light', 'housing') }}
    >
      <Image source={require('../../assets/splash-owl.png')} style={{ width: size, height: size, tintColor: dark ? color.bg : color.bg2 }} resizeMode="contain" />
    </View>
  );
}
