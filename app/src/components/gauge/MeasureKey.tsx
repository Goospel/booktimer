// 측정 키(언어 1.7-2) — 하우징 1행의 채움 키 하나(REQ-450): 높이 44 · 램프 6 + 8 · 측정 전 「읽기 시작」(공부는 label 「공부 시작」 — 홈 · 공부가 이 한 키를 쓴다, U4) · 측정 중 「측정 종료」 — 같은 자리 · 같은 크기(REQ-463).
// 두 라벨은 한글 넉 자 + 띄어쓰기로 폭이 같아 키가 들썩이지 않는다(Plex 한글 고정 폭). 라벨 · 램프는 두 겹 위아래 10 엇갈린 opacity로 바뀐다(언어 1.7-2 — Button swap · U3c — 홈 · 공부 키가 함께).
// VoiceOver는 키 하나가 지금 라벨만 읽는다(사라지는 겹은 숨김). 키 둘레 8은 하우징 누르기(서재 탭)에서 뺀다 — 빗나간 탭이 서재로 가지 않게(hitSlop 금지 · REQ-56). onPress는 받은 그대로(계약 4 — measureButton)
import { View } from 'react-native';

import { space } from '../../theme/tokens';
import { Button } from '../ui';

export function MeasureKey(p: { measuring: boolean; busy: boolean; label?: string; onPress: () => void }) {
  return (
    <View onStartShouldSetResponder={() => true} style={{ padding: space[2], margin: -space[2] }}>
      <Button kind="ink" swap={p.measuring} lamp={p.measuring ? 'on' : 'off'} label={p.measuring ? '측정 종료' : (p.label ?? '읽기 시작')} busy={p.busy} onPress={p.onPress} />
    </View>
  );
}
