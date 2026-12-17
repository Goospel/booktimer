// 개발자 응원하기(1.4.0 · 설계 2026-12-16 §5.4 · 블라인드 비교 채택 시안 67d57c8f3b). 상태는 이 화면 안에서만 바뀐다 — 감사도 라우트를 더하지 않는다.
// 판정 · 문구는 lib/tip.ts가 정하고 여기는 그대로 그린다. 움직임 0(정적 — 진행 표시는 시스템 것 하나).
// 대기 · 실패 · 못 불러옴은 Notice 기본 톤 한 줄 — 빨간 막대 · 경고 원을 쓰지 않는다(시안 메모 「경고 문구가 강조되는 게 아쉽다」 · 다시 누르면 되는 일이다).
import { Stack } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, View } from 'react-native';

import { OwlPlate } from '../components/OwlPlate';
import { Notice, Row, RowGroup, Screen, SectionLabel, Txt } from '../components/ui';
import type { StoreProduct } from '../lib/iap';
import {
  buyTip,
  loadTips,
  TIP_ENTRY,
  TIP_FAILED,
  TIP_LEAD,
  TIP_LOAD_FAILED,
  TIP_NOTE,
  TIP_REFUND,
  TIP_THANKS_BODY,
  TIP_THANKS_TITLE,
  TIP_WAITING,
  tipRows,
  type TipState,
  tipStore,
} from '../lib/tip';
import { color, space } from '../theme/tokens';

export default function Tip() {
  const [products, setProducts] = useState<StoreProduct[] | null>(null); // null = 묻는 중
  const [state, setState] = useState<TipState>('idle');
  const [picked, setPicked] = useState<string | null>(null);
  const lock = useRef(false); // 다시 그리기 전의 두 번째 누름까지 막는다

  const load = useCallback(() => {
    setProducts(null);
    void loadTips(tipStore).then(setProducts);
  }, []);
  useEffect(load, [load]);

  async function buy(id: string) {
    if (lock.current) return;
    lock.current = true;
    setPicked(id);
    setState('busy');
    const next = await buyTip(tipStore, id);
    lock.current = false;
    setState(next);
    if (next === 'thanks') AccessibilityInfo.announceForAccessibility(`${TIP_THANKS_TITLE}. ${TIP_THANKS_BODY}`);
  }

  const busy = state === 'busy';
  const rows = products && tipRows(products);
  const notice = state === 'waiting' ? TIP_WAITING : state === 'failed' ? TIP_FAILED : null;

  return (
    <Screen stacked scroll>
      <Stack.Screen options={{ title: TIP_ENTRY }} />
      <View style={{ gap: space[3] }}>
        {state === 'thanks' ? (
          <View>
            <OwlPlate size={88} />
            <Txt v="title" style={{ marginTop: space[5] }}>
              {TIP_THANKS_TITLE}
            </Txt>
            <Txt v="body" style={{ marginTop: space[1] }}>
              {TIP_THANKS_BODY}
            </Txt>
          </View>
        ) : (
          <Txt v="body">{TIP_LEAD}</Txt>
        )}
        <Txt v="aux" style={{ color: color.text2 }}>
          {TIP_NOTE}
        </Txt>
      </View>

      {/* 무리 위 32 = 화면 gap 16 + 16 */}
      <View style={{ marginTop: space[4] }}>
        <SectionLabel label="응원" />
        {rows === null ? (
          <View style={{ flexDirection: 'row', gap: space[2], alignItems: 'center', minHeight: 48 }}>
            <ActivityIndicator color={color.text2} />
            <Txt v="aux" style={{ color: color.text2 }}>
              불러오는 중이에요
            </Txt>
          </View>
        ) : rows.length === 0 ? (
          <Notice message={TIP_LOAD_FAILED} action={{ label: '다시 불러오기', onPress: load }} />
        ) : (
          <RowGroup>
            {rows.map((r) => (
              <Row key={r.id} title={r.title} value={r.price} w={400} disabled={busy} busy={busy && picked === r.id} onPress={() => void buy(r.id)} />
            ))}
          </RowGroup>
        )}
        {notice ? (
          <View style={{ marginTop: space[2] }}>
            <Notice message={notice} />
          </View>
        ) : null}
        <Txt v="foot" style={{ marginTop: space[2], color: color.text2 }}>
          {TIP_REFUND}
        </Txt>
      </View>
    </Screen>
  );
}
