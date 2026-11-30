// 쪽지 한 줄(F1 사양 §4.3-3 · §4.2-4) — 책 화면 「여백」 단 · 서재 「책 없는 여백」 단이 같은 모양을 쓴다.
// 옮긴 문장(왼쪽 선 · 2줄까지) → 생각 미리보기(서버가 접은 앞 80자 · 3줄까지) → 날짜 + 받은 질문이 있으면 「AI 질문」. 줄 하나 = 접근성 요소 하나.
// 언어 1.7-12 쪽지 행 — padding 16 0 · 옮긴 문장 15/22 ink 들여 12 + 1 ink 선 → 8 → 생각 17/26 → 8 → 날짜 13/18 text2. 선은 묶음(RowGroup)이 행 사이에만 긋는다.
// 옮긴 문장과 생각은 크기(15 대 17)와 자리(들여 · 선)로 가른다 — 색만으로 가르지 않는다(REQ-442).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Pressable, View } from 'react-native';

import { failText, session } from '../api/client';
import type { MarginSummary } from '../api/types';
import { deleteNote } from '../lib/draftSync';
import { noteRow } from '../lib/marginSave';
import { color, space } from '../theme/tokens';
import { AiBadge, Txt } from './ui';

/** 쪽지 줄 지우기(F1 §4.3-3) — 확인 창 → 서버 지우기 → 기기 칸 지우기. 책 화면 · 서재가 같이 쓴다(A1 리뷰 2 · 8). */
export function confirmRemoveNote(id: number, done: { removed: () => void; failed: (message: string) => void }) {
  Alert.alert('이 여백을 지울까요?', '지우면 되돌릴 수 없어요', [
    { text: '취소', style: 'cancel' },
    {
      text: '지우기',
      style: 'destructive',
      onPress: () =>
        void session
          .userId()
          .then((userId) => deleteNote(AsyncStorage, userId, id))
          .then(done.removed, (e) => done.failed(failText(e, '여백을 지우지 못했어요 — 잠시 뒤 다시 해 주세요'))),
    },
  ]);
}

export function NoteRow(p: { m: MarginSummary; onPress: () => void; onDelete?: () => void; source?: boolean }) {
  const r = noteRow(p.m);
  const del = p.onDelete;
  const source = p.source && r.quote && p.m.quoteSource ? p.m.quoteSource : null; // 책을 지운 쪽지의 출처 줄(J84)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={source ? `${r.label}, 출처: ${source}` : r.label}
      accessibilityHint="쪽지를 열어요"
      accessibilityActions={del ? [{ name: 'delete', label: '지우기' }] : undefined}
      onAccessibilityAction={del ? (e) => e.nativeEvent.actionName === 'delete' && del() : undefined}
      onLongPress={del}
      onPress={p.onPress}
      style={({ pressed }) => [
        { paddingVertical: space[4], gap: space[2] },
        pressed && { backgroundColor: color.pressInk },
      ]}
    >
      {r.quote ? (
        <View style={{ gap: space[1] }}>
          <View style={{ borderLeftWidth: 1, borderLeftColor: color.ink, paddingLeft: space[3] }}>
            <Txt v="quote" numberOfLines={2}>
              {r.quote}
            </Txt>
          </View>
          {source ? (
            <Txt v="foot" style={{ color: color.text2 }}>
              {source}
            </Txt>
          ) : null}
        </View>
      ) : null}
      {r.thought ? (
        <Txt v="preview" numberOfLines={3}>
          {r.thought}
        </Txt>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Txt v="foot" style={{ color: color.text2 }}>
          {r.date}
        </Txt>
        {r.ai ? <AiBadge /> : null}
      </View>
    </Pressable>
  );
}
