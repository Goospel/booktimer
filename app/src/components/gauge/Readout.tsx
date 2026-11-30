// 판독값(언어 1.7-9) — Mono 48/52 · −1 · 대기 text2 「0:00」 · 측정 중 ink clockLabel 꼴 · 큰 글자 상한 1.0(단계 readout이 진다).
// 자리 칸 위아래 8 = bg2 → 투명 덮개(시안 .roll mask — 하우징이 불투명이라 마스크 대신 덮개, 계획 D14). 자리 굴림은 U3b.
import { useColorScheme, View } from 'react-native';

import { clockLabel, durationLabel } from '../../lib/format';
import { fade } from '../../theme/surfaces';
import { color } from '../../theme/tokens';
import { Txt } from '../ui';

const LINE = 52;
const EDGE = 8;

export function Readout({ elapsed }: { elapsed: number | null }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return (
    <View style={{ height: LINE }}>
      {elapsed === null ? (
        // 대기 「0:00」은 그림이다 — 측정 전 상태는 키 · 작은 글이 읽힌다
        <Txt v="readout" numberOfLines={1} accessible={false} style={{ color: color.text2 }}>
          0:00
        </Txt>
      ) : (
        <Txt v="readout" numberOfLines={1} accessibilityLabel={`측정 중, ${durationLabel(elapsed)}`}>
          {clockLabel(elapsed)}
        </Txt>
      )}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: EDGE, backgroundImage: fade(scheme, 'rollTop') }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: EDGE, backgroundImage: fade(scheme, 'rollBottom') }} />
    </View>
  );
}
