// 질문 시트(언어 3.4-7 · 1.7-18 · 1.11 M2). 반 높이 유리 → 끌어 올리면 전체(불투명 — 시스템 몫).
// 머리 「이 쪽지에서 받은 질문 1/8」(「1/8」만 Mono) · 부제 = 마지막 라운드 이름 · 오늘 남은 질문(「 · 」에서만 줄이 바뀐다) · 섹션 라벨 없음(묶음 하나).
// 마지막 라운드만 펼치고 지난 라운드는 「지난 질문 M개」 하나로 접는다(펼치면 라운드마다 섹션 라벨). 질문을 누르면 띠에 오른다 — 본문에는 들어가지 않는다(REQ-47).
// 넣기 · 복사 단추는 없고 질문 글자는 고를 수 없다(RN Text 기본 — 소스 가드).
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import type { Question, QuestionLog, Round } from '../api/types';
import { ROUNDS_MAX } from '../lib/aiStep';
import { animateTo, useReduced } from '../lib/animate';
import { haptic, kindOf } from '../lib/haptics';
import { transitionFor } from '../lib/motion';
import { isPicked, roundTitle, sheetRounds } from '../lib/questions';
import { color, layout, radius, space } from '../theme/tokens';
import { Sheet } from './Sheet';
import { AiBadge, Button, SectionLabel, Txt } from './ui';

const HAIR = 0.5;
const LAST_ROUND = '이 쪽지에서 받을 수 있는 질문을 모두 받았어요 — 이제 내 생각으로 이어 가 보세요';
/** 조각 안에서는 줄을 바꾸지 않는다 — 띄어쓰기를 NBSP로 */
const nb = (s: string) => s.replace(/ /g, ' ');

export function QuestionSheet(p: {
  open: boolean;
  onClose: () => void;
  log: QuestionLog;
  focus: string | null;
  remainingToday: number;
  materials: { included: number; excluded: number } | null;
  busy: boolean;
  onPick: (q: Question) => void;
  onAgain: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { latest, past } = sheetRounds(p.log);
  const rounds = p.log.rounds.length;
  const pastCount = past.reduce((n, r) => n + r.questions.length, 0);
  const pick = (q: Question) => {
    haptic(kindOf('questionPick'));
    p.onPick(q);
  };
  const cards = (r: Round) => (
    <View style={{ gap: space[2] }}>
      {r.questions.map((q, i) => (
        <Card key={i} q={q} picked={isPicked(q, p.focus)} onPress={() => pick(q)} />
      ))}
    </View>
  );
  const left = nb(`오늘 남은 질문 ${p.remainingToday}번`);
  return (
    <Sheet open={p.open} onClose={p.onClose} snap={['half', 'full']}>
      <View style={{ gap: space[1] }}>
        <Txt v="title">
          {'이 쪽지에서 받은 질문 '}
          <Txt v="tick" style={{ color: color.text2 }}>{`${rounds}/${ROUNDS_MAX}`}</Txt>
        </Txt>
        <Txt v="aux" style={{ color: color.text2, fontVariant: ['tabular-nums'] }}>
          {latest ? `${nb(roundTitle(latest.step))} · ${left}` : left}
        </Txt>
        {p.materials && p.materials.excluded > 0 ? (
          <Txt v="aux" style={{ color: color.text2 }}>
            {`재료 ${p.materials.included + p.materials.excluded}개 중 ${p.materials.included}개를 보냈어요(오래된 여백부터 뺐어요)`}
          </Txt>
        ) : null}
        {rounds >= ROUNDS_MAX ? (
          <Txt v="aux" style={{ color: color.text2 }}>
            {LAST_ROUND}
          </Txt>
        ) : null}
      </View>
      {/* 부제 아래 16(시트 gap 12 + 4) */}
      {latest ? <View style={{ marginTop: space[1] }}>{cards(latest)}</View> : null}
      {latest && rounds < ROUNDS_MAX ? <Button kind="outline" full label="질문 다시 받기" busy={p.busy} onPress={p.onAgain} /> : null}
      {past.length > 0 ? (
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`지난 질문 ${pastCount}개`}
            accessibilityState={{ expanded }}
            onPress={() => setExpanded((v) => !v)}
            style={({ pressed }) => [
              { minHeight: layout.hit, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
              pressed && { backgroundColor: color.pressInk },
            ]}
          >
            <Txt v="aux" w={500}>{`지난 질문 ${pastCount}개`}</Txt>
            <Txt v="aux" style={{ color: color.text2 }}>
              {expanded ? '접기' : '펼치기'}
            </Txt>
          </Pressable>
          {expanded
            ? past.map((r) => (
                <View key={r.at} style={{ marginTop: space[4] }}>
                  <SectionLabel label={roundTitle(r.step)} />
                  {cards(r)}
                </View>
              ))
            : null}
        </View>
      ) : null}
    </Sheet>
  );
}

/** 질문 카드(판 — r8 · padding 16 · 0.5 line) — 「AI 질문」 배지(+ 「지금 답하는 질문」) → 질문 → AI가 짚은 내 문장(들여 12 + 1 mark 선). 누름 scale .98 */
function Card({ q, picked, onPress }: { q: Question; picked: boolean; onPress: () => void }) {
  const reduced = useReduced();
  const press = useSharedValue(0);
  const veil = useSharedValue(0);
  const lift = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.02 * press.value }] }));
  const veilStyle = useAnimatedStyle(() => ({ opacity: veil.value }));
  const to = (v: number) => {
    animateTo(press, reduced ? 0 : v, transitionFor('press', { reduced, prop: 'transform' }));
    animateTo(veil, v, transitionFor('press', { reduced, prop: 'opacity' }));
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={q.anchor ? `AI 질문: ${q.text}, 짚은 곳: ${q.anchor}` : `AI 질문: ${q.text}`}
      accessibilityHint="이 질문을 띠에 올려요"
      accessibilityState={{ selected: picked }}
      onPress={onPress}
      onPressIn={() => to(1)}
      onPressOut={() => to(0)}
    >
      <Animated.View style={[{ padding: space[4], gap: space[2], borderRadius: radius.m, borderWidth: HAIR, borderColor: color.line, backgroundColor: color.bg2, overflow: 'hidden' }, lift]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color.pressInk }, veilStyle]} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <AiBadge />
          {picked ? (
            <Txt v="foot" style={{ color: color.text2 }}>
              지금 답하는 질문
            </Txt>
          ) : null}
        </View>
        <Txt v="question">{q.text}</Txt>
        {q.anchor ? (
          <View style={{ marginTop: space[1], borderLeftWidth: 1, borderLeftColor: color.mark, paddingLeft: space[3] }}>
            <Txt v="aux" style={{ color: color.text2 }}>
              {q.anchor}
            </Txt>
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}
