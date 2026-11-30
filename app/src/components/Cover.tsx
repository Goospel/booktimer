// 표지(언어 1.7.1) — 크기 다섯 S · M · L · XL · XXL(1 : 1.45). 천 표지 = 제목 해시 색 면 + 결 + 160° 빛 + 왼쪽 등 그림자 + 세로 조판,
// 사진 표지 = 사진 + 등 그림자. 그림자 「표지」 층 · r2. 그림이라 읽히지 않는다(U-33 — 같은 제목이 옆에 13pt 이상 글자로 있다).
// 다리 파일: 안 옮긴 화면이 넘기는 옛 크기 row · card · head는 U9까지 옛 그림(첫 글자 이니셜)으로 그린다 — legacy에서 cover · Stage만 읽는다.
import { Image as Photo } from 'expo-image';
import { Image, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { type CoverLayout, coverLayout } from '../lib/coverLayout';
import { coverColor, initialOf } from '../theme/cover';
import { cover as oldCover, type Stage as OldStage } from '../theme/legacy';
import { grain, shadow, spine } from '../theme/surfaces';
import { cover, font, radius } from '../theme/tokens';
import { Txt } from './ui';

export type CoverSize = 'S' | 'M' | 'L' | 'XL' | 'XXL';
type OldSize = 'row' | 'card' | 'head';

const hidden = { accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };
const isOld = (s: CoverSize | OldSize): s is OldSize => s in oldCover;

export function Cover(p: { title: string; coverUrl: string | null; size: CoverSize | OldSize }) {
  if (isOld(p.size)) return <OldCover title={p.title} coverUrl={p.coverUrl} size={p.size} />;
  return <ClothCover title={p.title} coverUrl={p.coverUrl} size={p.size} />;
}

// 면 · 결 · 그림자(안쪽 0.5 테두리 포함)를 한 상자에 — 자르는 안 상자를 두면 불투명 면이 안쪽 테두리를 덮는다(시안 .cover도 한 요소).
// overflow를 쓰지 않으니 자식(등 그림자 · 사진)은 스스로 r2 모서리를 둔다
function ClothCover(p: { title: string; coverUrl: string | null; size: CoverSize }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const { width: w, height: h } = cover[p.size];
  const frame = { width: w, height: h, borderRadius: radius.s, boxShadow: shadow(scheme, 'cover') };
  const edge = (
    <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: w * 0.117, borderTopLeftRadius: radius.s, borderBottomLeftRadius: radius.s, backgroundImage: spine }} />
  );
  if (p.coverUrl) {
    return (
      <View style={frame} {...hidden}>
        <Photo source={{ uri: p.coverUrl }} style={[StyleSheet.absoluteFill, { borderRadius: radius.s }]} contentFit="cover" accessible={false} />
        {edge}
      </View>
    );
  }
  return (
    <View style={[frame, { backgroundColor: coverColor(p.title) }, grain(p.size)]} {...hidden}>
      {edge}
      <Spine set={coverLayout(p.title)} w={w} h={h} />
    </View>
  );
}

/** 세로 조판 — 단마다 글자를 쌓은 View(오른쪽부터) · 띄어쓰기 = 0.3 × 글자 높이 View · 자간 = 글자 ÷ 12 · 오른쪽 0.15w · 위 0.115h.
 *  넘침 물러남(scale 0.4)은 첫 글자 하나를 등 그림자 뺀 면 가운데에. 고정 크기 그림이라 큰 글자를 따르지 않는다 */
function Spine(p: { set: CoverLayout; w: number; h: number }) {
  const { columns, scale } = p.set;
  const fs = p.w * scale;
  const glyph = { fontFamily: font.sans600, fontSize: fs, lineHeight: fs, color: cover.fg, textAlign: 'center' as const };
  if (scale === 0.4) {
    const back = p.w * 0.117;
    return (
      <View style={{ position: 'absolute', left: back, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
        <Text allowFontScaling={false} style={[glyph, { width: fs }]}>
          {columns[0].chars[0]}
        </Text>
      </View>
    );
  }
  const gap = fs / 12;
  return (
    <View style={{ position: 'absolute', right: p.w * 0.15, top: p.h * 0.115, flexDirection: 'row-reverse', alignItems: 'flex-start' }}>
      {columns.map((c, ci) => (
        <View key={ci} style={{ width: fs * 1.25, alignItems: 'center', gap }}>
          {c.chars.flatMap((ch, i) => [
            ...(c.spaces.includes(i) ? [<View key={`s${i}`} style={{ height: fs * 0.3 }} />] : []),
            <Text key={i} allowFontScaling={false} style={glyph}>
              {ch}
            </Text>,
          ])}
        </View>
      ))}
    </View>
  );
}

// ── 옛 크기(U9까지 — 안 옮긴 화면의 서재 row · 홈 card · 책 head) ──
const INITIAL: Record<OldSize, OldStage> = { row: 'Q1', card: 'H2', head: 'D2' };

function OldCover(p: { title: string; coverUrl: string | null; size: OldSize }) {
  const box = oldCover[p.size];
  const style = { width: box.width, height: box.height };
  if (p.coverUrl) return <Image source={{ uri: p.coverUrl }} style={style} resizeMode="cover" {...hidden} />;
  return (
    <View style={[style, { backgroundColor: coverColor(p.title), alignItems: 'center', justifyContent: 'center' }]} {...hidden}>
      {/* 고정 크기 상자라 큰 글자를 따르면 넘친다(사양 §11-7) */}
      <Txt v={INITIAL[p.size]} allowFontScaling={false} style={{ color: oldCover.fg }}>
        {initialOf(p.title)}
      </Txt>
    </View>
  );
}
