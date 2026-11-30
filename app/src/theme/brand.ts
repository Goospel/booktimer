// 각 사 공식 값(앱 토큰 밖 예외 — 범위 보충 :144 · 설계 §5 브랜드 값). REQ-54 가드는 theme/ 밖의 날 색만 막는다.
import type { TextStyle } from 'react-native';

export const brand = {
  radius: 12, // 카카오 가이드 글 값 — F-A 안A 확정(2026-10-26)이라 Apple · Google도 12
  google: { fill: '#FFFFFF', stroke: '#747775', text: '#1F1F1F' },
  // Google 공식 다크 테마(branding-guidelines 「Dark」 — Fill #131314 · Stroke #8E918F · Font #E3E3E3, 2026-11-30 문서 대조). 실기기 렌더는 U-246
  googleDark: { fill: '#131314', stroke: '#8E918F', text: '#E3E3E3' },
  kakao: { fill: '#FEE500', stroke: null, text: 'rgba(0, 0, 0, 0.85)' }, // 두 테마 같음
  /** 브랜드 버튼 글자 — 시스템 글꼴 16/22 500(언어 1.3.1 「시스템 글꼴을 쓰는 곳」 · 큰 글자 고정은 부르는 쪽 maxFontSizeMultiplier 1).
   *  Plex face가 아니라 시스템 글꼴의 굵기라 fontWeight를 theme/에 둔다(REQ-470은 theme/ 밖 소스만 본다) */
  label: { fontSize: 16, lineHeight: 22, fontWeight: '500' } satisfies TextStyle,
} as const;
