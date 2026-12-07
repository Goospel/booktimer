// 탭 바 위 액세서리(언어 1.7-17 · 1.10 ④ · REQ-477) — 측정 중일 때만 탭 틀이 단다(유리 캡슐 · 등장 곡선은 시스템 — 앱은 안쪽 글만 그린다, REQ-476).
// regular = [점 6 signal] 8 [「읽는 중」 15/20 500] 8 [책 제목 15/20 600 말줄임] [시계 Mono 17/20] · inline(탭이 원으로 줄었을 때) = [점] [시계].
// 유리 위 글자는 ink만(언어 1.2.2) · 누르면 측정 중인 쪽으로(독서 = 홈 탭 · 공부 = 공부 층 — REQ-566) · 「측정 종료」 단추는 없다(사양 결정 6).
// 시스템이 regular · inline 두 사본을 함께 띄워 상태를 나누지 않는다 — 측정 값은 탭 틀이 측정 가게에서 읽어 props로 넘기고, 1초 틱만 사본마다 돈다(hooks.d.ts 주석).
// 틱은 홈 · 공부 판독값과 같은 꼴(useSecondTick — 시작 시각의 초 경계)이라 같은 화면에서 두 시계가 엇갈리지 않는다(원칙 1.1-1 — U3b 리뷰).
import { router } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useEffect, useReducer, useState, useSyncExternalStore } from 'react';
import { Pressable, View } from 'react-native';

import { type AccessoryState, accessoryOf, accessoryRecheckDelay } from '../lib/accessory';
import { clockLabel, durationLabel } from '../lib/format';
import { SESSION_CAP_MS } from '../lib/goalProgress';
import { confirmedOf, measureStore } from '../lib/measureSync';
import { studySwitch } from '../lib/studySwitch';
import { useSecondTick } from '../lib/useMeasureDashboard';
import { effectiveDashboard } from '../lib/visibleDashboard';
import { color, radius, space } from '../theme/tokens';
import { Txt } from './ui';

/**
 * 지금 측정(독서 · 공부) — 화면과 같은 보이는 대시보드(측정 가게 + 기기 원장)로 판정한다. 측정 전이면 null.
 * 가게가 알리지 않아도 상한(기기 6시간 · 서버 6시간 10분) 순간에 한 번 더 판정한다 — 앱을 앞에 둔 채 넘겨도 홈과 같이 꺼진다
 */
export function useMeasureAccessory(): AccessoryState | null {
  const snap = useSyncExternalStore(measureStore.subscribe, measureStore.get);
  const [turn, recheck] = useReducer((n: number) => n + 1, 0);
  const acc = snap?.base ? accessoryOf(effectiveDashboard(snap.base, snap.ledger, Date.now(), confirmedOf(snap)).d) : null;
  const startedAt = acc?.startedAt ?? null;
  useEffect(() => {
    const ms = startedAt === null ? null : accessoryRecheckDelay(startedAt, Date.now());
    if (ms === null) return;
    const id = setTimeout(recheck, ms);
    return () => clearTimeout(id);
  }, [startedAt, turn]);
  return acc;
}

export function Accessory({ acc }: { acc: AccessoryState }) {
  const regular = NativeTabs.BottomAccessory.usePlacement() === 'regular';
  const [now, setNow] = useState(Date.now());
  useSecondTick(acc.startedAt, setNow);
  const seconds = Math.min(Math.max(0, now - acc.startedAt), SESSION_CAP_MS) / 1000; // 홈 판독값과 같은 상한
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[acc.label, acc.title, durationLabel(seconds)].filter(Boolean).join(', ')}
      accessibilityHint={acc.mode === 'reading' ? '홈을 열어요' : '공부를 열어요'}
      onPress={() => (acc.mode === 'study' ? studySwitch.set(true) : router.navigate('/'))}
      style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingLeft: regular ? 18 : space[3], paddingRight: regular ? space[5] : space[3] }}
    >
      <View style={{ width: 6, height: 6, borderRadius: radius.round, backgroundColor: color.signal }} />
      {regular ? (
        <>
          <Txt v="key" numberOfLines={1} accessible={false}>
            {acc.label}
          </Txt>
          <View style={{ flex: 1, minWidth: 0 }}>
            {acc.title ? (
              <Txt v="key" w={600} numberOfLines={1} accessible={false}>
                {acc.title}
              </Txt>
            ) : null}
          </View>
        </>
      ) : null}
      <Txt v="gauge" numberOfLines={1} accessible={false}>
        {clockLabel(seconds)}
      </Txt>
    </Pressable>
  );
}
