// 올빼미 각인 판(언어 1.7-25) — 정사각 · 그림자 1 · 판 = ink · 실루엣 = 라이트 bg2 / 다크 bg. 로그인 88 · 책 화면 빈 여백 56 · 쪽지 채팅 올빼미 차례 32 · 블로그 각주 20.
// 모서리 88 · 56 = r12 · 32 = r8 · 20 = 5(시안 23 `.av` · `.foot .av` — 여백 채팅 설계 §5.4). 작은 판(32 · 20)은 그림을 판의 26/32로 줄여 둘레를 남긴다.
// 그림은 투명 바탕 splash-owl.png 하나를 tintColor로 칠한다(새 그림 0). 꾸밈 그림이라 읽히지 않는다(뜻은 옆 글이 진다).
import { Image, useColorScheme, View } from 'react-native';

import { shadow } from '../theme/surfaces';
import { color, radius } from '../theme/tokens';

const CORNER = { 20: 5, 32: radius.m, 56: radius.l, 88: radius.l } as const;

export function OwlPlate({ size }: { size: 20 | 32 | 56 | 88 }) {
  const dark = useColorScheme() === 'dark';
  const art = size <= 32 ? Math.round((size * 26) / 32) : size;
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: CORNER[size], backgroundColor: color.ink, boxShadow: shadow(dark ? 'dark' : 'light', 'housing'), alignItems: 'center', justifyContent: 'center' }}
    >
      <Image source={require('../../assets/splash-owl.png')} style={{ width: art, height: art, tintColor: dark ? color.bg : color.bg2 }} resizeMode="contain" />
    </View>
  );
}
