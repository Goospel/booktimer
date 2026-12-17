// 올빼미 차례(여백 채팅 설계 2026-12-13 §5.4 · 시안 23 ① · ④). 말풍선에는 AI 질문(Question.text)만 싣는다 — 인사 · 칭찬 · 요약 · 안내 0(REQ-728 —
// 이 파일의 한글 문구는 허용 목록 안에만 있다). AI 표시는 이 함수 본문의 AiBadge(REQ-727 · R-12). 글자 선택 · 복사 0(REQ-47).
// 고르기는 마지막 라운드만 — 누르면 화면이 칸의 focus만 바꾼다(차례 · 입력칸에 질문 글자를 넣지 않는다 — REQ-221 · 729).
import { useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';

import type { Question } from '../api/types';
import { isPicked } from '../lib/questions';
import { color, layout, radius, space } from '../theme/tokens';
import { owlRight } from './ChatTurns';
import { Icon } from './Icon';
import { OwlPlate } from './OwlPlate';
import { AiBadge, Txt } from './ui';

type OwlTurnProps = {
  view: { choices: Question[] | null; shown: Question | null; others: Question[]; pickable: boolean };
  focus: string | null;
  /** FOLLOW 라운드의 보이는 질문 anchor · 구절이 사라져도 남는다(aboutOf) */
  about: string | null;
  /** 마지막 ASK이고 재료를 뺐을 때만 */
  materials: { included: number; excluded: number } | null;
  busy: boolean;
  onPick: (q: Question) => void;
};

const AVATAR = 32;
const BUBBLE = { borderTopLeftRadius: 2, borderTopRightRadius: radius.l, borderBottomRightRadius: radius.l, borderBottomLeftRadius: radius.l } as const;

function Radio({ on, size }: { on: boolean; size: 16 | 18 }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1.5, borderColor: color.mark, alignItems: 'center', justifyContent: 'center', marginTop: 4 }}>
      {on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color.ink }} /> : null}
    </View>
  );
}

/** 질문 한 줄 — 누를 수 있으면 radio(고른 것 = 점), 아니면 글만 */
function Pick(p: { q: Question; on: boolean; pickable: boolean; busy: boolean; small?: boolean; onPick: (q: Question) => void }) {
  const text = (
    <Txt v={p.small ? 'aux' : 'question'} w={p.small ? undefined : 500} style={{ flex: 1, color: p.small ? color.text2 : color.ink }}>
      {p.q.text}
    </Txt>
  );
  if (!p.pickable) return text;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={p.q.text}
      accessibilityState={{ checked: p.on, disabled: p.busy }}
      disabled={p.busy}
      onPress={() => p.onPick(p.q)}
      style={({ pressed }) => [{ flexDirection: 'row', gap: space[3], minHeight: layout.hit, paddingVertical: space[2] }, pressed && { backgroundColor: color.pressInk }]}
    >
      <Radio on={p.on} size={p.small ? 16 : 18} />
      {text}
    </Pressable>
  );
}

export function OwlTurn(p: OwlTurnProps) {
  const [open, setOpen] = useState(false);
  const { choices, shown, others, pickable } = p.view;
  const pick = (q: Question) => {
    setOpen(false); // 고르면 접는다
    p.onPick(q);
  };
  return (
    <View style={{ flexDirection: 'row', gap: space[2], marginRight: owlRight(useWindowDimensions().fontScale) }}>
      <OwlPlate size={AVATAR} />
      <View style={{ flex: 1, gap: space[2] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: AVATAR }}>
          <Txt v="foot" w={600}>
            올빼미
          </Txt>
          <AiBadge short />
        </View>
        {p.about !== null ? (
          <View style={{ borderLeftWidth: 2, borderLeftColor: color.mark, paddingLeft: space[2] }}>
            <Txt v="foot" style={{ color: color.text2 }}>{`「${p.about}」에 이어진 질문`}</Txt>
          </View>
        ) : null}
        {choices !== null ? (
          <>
            <View accessibilityRole="radiogroup" accessibilityLabel="올빼미" style={[BUBBLE, { borderWidth: 1, borderColor: color.mark, paddingHorizontal: 14, paddingVertical: space[1] }]}>
              {choices.map((q, k) => (
                <View key={k} style={k > 0 ? { borderTopWidth: 0.5, borderTopColor: color.line } : undefined}>
                  <Pick q={q} on={isPicked(q, p.focus)} pickable={pickable} busy={p.busy} onPick={pick} />
                </View>
              ))}
            </View>
            {/* 시안 23 .hint — 말풍선 바깥 아래 */}
            <Txt v="foot" style={{ color: color.text2 }}>
              하나를 고르면 그 질문에 답해요
            </Txt>
          </>
        ) : shown !== null ? (
          <View style={[BUBBLE, { borderWidth: 1, borderColor: color.mark, paddingHorizontal: 14, paddingTop: pickable ? space[1] : 10, paddingBottom: pickable ? space[1] : 12 }]}>
            <Pick q={shown} on={isPicked(shown, p.focus)} pickable={pickable} busy={p.busy} onPick={pick} />
          </View>
        ) : null}
        {others.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen((o) => !o)}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: space[1], minHeight: layout.hit, alignSelf: 'flex-start' }, pressed && { opacity: 0.7 }]}
          >
            <Txt v="foot" style={{ color: color.text2 }}>{`다른 질문 ${others.length}개`}</Txt>
            <Icon name={open ? 'chevron.up' : 'chevron.down'} size={12} tint={color.text2} />
          </Pressable>
        ) : null}
        {open && others.length > 0 ? (
          <View accessibilityRole={pickable ? 'radiogroup' : undefined} style={{ borderLeftWidth: 1, borderLeftColor: color.line, paddingLeft: space[3], gap: pickable ? 0 : space[2] }}>
            {others.map((q, k) => (
              <Pick key={k} q={q} on={isPicked(q, p.focus)} pickable={pickable} busy={p.busy} small onPick={pick} />
            ))}
          </View>
        ) : null}
        {p.materials !== null && p.materials.excluded > 0 ? (
          <Txt v="foot" style={{ color: color.text2 }}>
            {`재료 ${p.materials.included + p.materials.excluded}개 중 ${p.materials.included}개를 보냈어요(오래된 여백부터 뺐어요)`}
          </Txt>
        ) : null}
      </View>
    </View>
  );
}
