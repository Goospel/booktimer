// 홈 ↔ 공부 덮개 층(공부 전환 설계 2026-12-04 개정 3 · 4.1 · 8.3 · 시안 G-switch). 공부는 탭이 아니라 홈 왼쪽의 층이다 —
// 홈에서 왼→오로 밀면 손가락을 1:1로 따라 왼쪽에서 들어와 탭 바까지 덮고, 공부에서 오→왼이면 돌아간다. 홈 오→왼은 받기만 한다(아무 일 없음).
// 층 순서: 뒤 바탕 → 홈 카드(NativeTabs + 그늘) → 공부 카드 → 정착 덮개(카드 설계 2026-12-07 · 시안 가) — 형제 RN 뷰가 뒤에 오면 시스템 탭 바 위에 그려진다(3.1).
// 판단은 lib/studySwitch(순수 · 테스트)가 하고 여기는 연결만 한다. 부르는 자리는 가드(forbidden.test 「공부 전환」)가 잠근다.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useIsFocused } from 'expo-router';
import { createContext, type ReactElement, type ReactNode, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { StyleSheet, useColorScheme, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, type SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { animateTo, useReduced } from '../lib/animate';
import { nextMidnightOf } from '../lib/goalProgress';
import { type Transition, transitionFor } from '../lib/motion';
import {
  backdropOf,
  CARD_RADIUS,
  cardTransform,
  HINT_KEY,
  type HintState,
  hintLearned,
  hintSeen,
  hintVisible,
  homeCard,
  learnedBy,
  parseHint,
  progressOf,
  releaseVelocity,
  SAMPLE_MS,
  settleFor,
  studyCard,
  studySwitch,
  SWITCH_SLOP,
  switchTarget,
} from '../lib/studySwitch';
import { edgeShade } from '../theme/surfaces';
import { color, space } from '../theme/tokens';
import { Icon } from './Icon';
import { Txt } from './ui';

type SwitchCtx = {
  p: SharedValue<number>; // 진행(0 = 독서 · 1 = 공부)
  target: SharedValue<0 | 1>; // 정착 목표 — 「손으로 놓은 정착」 표시 대신 이것 하나
  w: SharedValue<number>; // 창 폭
  t: Transition; // 정착
  hint: HintState | null; // 첫 사용 안내 — null = 아직 못 읽음(안내 0)
  seen: (day: number) => void;
  learn: () => void;
};
const Ctx = createContext<SwitchCtx | null>(null);
function useSwitch(): SwitchCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('StudySwitch 안에서만 쓴다');
  return c;
}

/** 공부 층이 열려 있나 — 화면 밖(위젯 주소 · 로그아웃)에서도 바뀐다 */
export const useStudyOpen = () => useSyncExternalStore(studySwitch.subscribe, studySwitch.get);

/** study = 공부 화면(_layout이 넘긴다 — 여기서 Study를 import하지 않아 순환 0) · children = NativeTabs */
export function StudySwitch({ study, children }: { study: ReactNode; children: ReactNode }) {
  const reduced = useReduced();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light'; // 문자열 색(edgeShade)만 — 나머지 색은 DynamicColorIOS(color)
  const { width } = useWindowDimensions();
  const w = useSharedValue(width);
  useEffect(() => {
    w.value = width; // 회전 · 분할 · Stage Manager
  }, [width]);
  const open = useStudyOpen();
  const p = useSharedValue(open ? 1 : 0); // 차가운 시작(위젯 공부 종료 — +native-intent가 마운트 전에 연다)이면 열린 채 마운트
  const target = useSharedValue<0 | 1>(open ? 1 : 0);
  // 정착 = 판 스프링(시안 --sp-panel 517ms = 'plate') · 줄이기면 150ms linear(p가 opacity만 몬다)
  const t0 = transitionFor('plate', { reduced, prop: 'opacity' });
  // 정착은 목표를 넘지 않는다 — 층 끝 = 화면 끝이라 넘으면 너머가 비친다(정착 도중 다시 잡아 목표 바로 앞에서 빠르게 놓은 손)
  const t: Transition = t0.type === 'spring' ? { type: 'spring', config: { ...t0.config, overshootClamping: true } } : t0;

  // 첫 사용 안내 상태 — 저장값 읽기 · 쓰기는 여기 한 곳. 갱신은 함수형이라 낡은 값이 learned를 덮지 않는다(6.1)
  const [hint, setHint] = useState<HintState | null>(null);
  useEffect(() => {
    // 못 읽으면 처음 상태 · 그새 배웠으면 읽은 값으로 덮지 않는다
    void AsyncStorage.getItem(HINT_KEY)
      .catch(() => null)
      .then((raw) => setHint((s) => s ?? parseHint(raw)));
  }, []);
  useEffect(() => {
    // hintSeen이 같은 날 같은 객체를 돌려주므로 날마다 한 번만 쓴다
    if (hint) void AsyncStorage.setItem(HINT_KEY, JSON.stringify(hint)).catch(() => {});
  }, [hint]);
  const seen = useCallback((day: number) => setHint((s) => (s ? hintSeen(s, day) : s)), []);
  const learn = useCallback(() => setHint((s) => hintLearned(s ?? parseHint(null))), []);

  useEffect(() => {
    // 단추 · 위젯 · VoiceOver · 로그아웃이 바꾼 열림 — 손으로 놓은 것은 목표가 이미 같다(놓은 속도를 덮지 않는다)
    const to = settleFor(target.value, open);
    if (to === null) return;
    target.value = to;
    animateTo(p, to, t);
  }, [open]);

  return (
    <Ctx.Provider value={{ p, target, w, t, hint, seen, learn }}>
      <View style={{ flex: 1 }}>
        <Cards study={study} open={open} reduced={reduced} scheme={scheme}>
          {children}
        </Cards>
        <SettleCatcher />
      </View>
    </Ctx.Provider>
  );
}

// 모서리는 움직이는 동안만(카드 설계 6.2) — 쉬는 화면은 자르지 않는다. 자르는 뷰엔 그림자 · 테두리 · outline을 두지 않는다(RN이 자식을 새 컨테이너로 옮긴다 — 3.1-6)
const CARD_ROUND = { overflow: 'hidden', borderRadius: CARD_RADIUS, borderCurve: 'continuous' } as const;

/** 층이 움직이는 중인가(끄는 중 · 정착 중) = 진행 ≠ 목표 — 정착 덮개 · 카드 모서리가 함께 쓴다 */
function useMoving(): boolean {
  const { p, target } = useSwitch();
  const [moving, setMoving] = useState(false);
  useAnimatedReaction(
    () => p.value !== target.value,
    (now, before) => {
      if (now !== before) scheduleOnRN(setMoving, now);
    },
  );
  return moving;
}

// 카드 바꾸기(시안 가) — 모양은 lib(homeCard · studyCard · backdropOf)가 정하고 여기는 연결만 한다.
// moving을 여기 둔다 — StudySwitch에 두면 Provider 값이 바뀌어 끄는 중에 모든 SwitchPan이 다시 그려진다(그 틈의 END가 버려질 수 있다)
function Cards({ study, open, reduced, scheme, children }: { study: ReactNode; open: boolean; reduced: boolean; scheme: 'light' | 'dark'; children: ReactNode }) {
  const { p, w } = useSwitch();
  const moving = useMoving();
  const round = moving && !reduced ? CARD_ROUND : null;
  const back = useAnimatedStyle(() => ({ opacity: backdropOf(p.value) }));
  const home = useAnimatedStyle(() => ({
    opacity: p.value < 1 ? 1 : 0, // 열린 동안은 그리지 않는다(유리 표본도 멈춘다)
    transform: cardTransform(homeCard(p.value, w.value, reduced)),
  }));
  const sink = useAnimatedStyle(() => ({ opacity: homeCard(p.value, w.value, reduced).shade }));
  // 평소 1 · 닫히면 0 — 회전 · 분할로 폭이 커지는 프레임에 닫힌 층이 비치지 않게. 줄이기면 제자리에서 opacity만
  const layer = useAnimatedStyle(() => ({
    opacity: reduced ? p.value : p.value > 0 ? 1 : 0,
    transform: cardTransform(studyCard(p.value, w.value, reduced)),
  }));
  const rise = useAnimatedStyle(() => ({ opacity: studyCard(p.value, w.value, reduced).shade }));
  const edge = useAnimatedStyle(() => ({ opacity: Math.min(1, p.value * 10) })); // 조금만 나와도 다 보인다
  return (
    <>
      <Animated.View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[StyleSheet.absoluteFill, { backgroundColor: color.backdrop }, back]}
      />
      {/* 홈 카드 — NativeTabs(탭 바 · 액세서리째) + 그늘. 모서리를 켜고 꺼도 납작해지지 않게(자식 옮김 0) */}
      <Animated.View collapsable={false} style={[{ flex: 1 }, round, home]}>
        {children}
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, { backgroundColor: color.dim }, sink]}
        />
      </Animated.View>
      <Animated.View
        style={[StyleSheet.absoluteFill, layer]}
        pointerEvents={open ? 'auto' : 'none'}
        accessibilityViewIsModal={open}
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
        onAccessibilityEscape={() => studySwitch.set(false)}
      >
        <View collapsable={false} style={[StyleSheet.absoluteFill, { backgroundColor: color.bg }, round]}>
          {study}
          <Animated.View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[StyleSheet.absoluteFill, { backgroundColor: color.rise }, rise]}
          />
        </View>
        {/* 앞 가장자리(카드 오른쪽 끝 바깥 · 자르는 안쪽 밖) — 그림자 24 + 선 0.5. 둥근 귀퉁이 밖으로 삐지지 않게 위아래를 모서리만큼 들인다 */}
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            { position: 'absolute', top: CARD_RADIUS, bottom: CARD_RADIUS, left: '100%', width: 24, backgroundImage: edgeShade(scheme), borderLeftWidth: 0.5, borderLeftColor: color.edgeLine },
            edge,
          ]}
        />
      </Animated.View>
    </>
  );
}

// 정착 덮개(개정 3 결정 6) — 층이 움직이는 동안(끄는 중 · 정착 약 0.5초)만 누름을 받는다 = 그동안의 누름은 먹는다(iOS 스크롤 감속 중 누름과 같은 규약).
// 받은 손은 제 SwitchPan이 잡는다 — 닿는 순간 정착이 멈추고 끌면 이어 끌기 · 그냥 떼면 가던 쪽으로 마저.
// 덮개가 없으면 닫히는 층 뒤의 홈 하우징(면 전체 = 서재)이 눌린다
function SettleCatcher() {
  const moving = useMoving();
  // 감지기 뷰는 box-none — 'none'이면 손이 아래(층 · NativeTabs)로 그대로 간다
  return (
    <SwitchPan>
      <View pointerEvents={moving ? 'auto' : 'none'} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill} />
    </SwitchPan>
  );
}

// 첫 사용 안내 — 홈 큰 제목 줄 오른쪽(6.1). 나타남 · 사라짐 = 판 스프링 opacity · 다 빠지면 줄째 걷는다(REQ-453 꼴).
// Appear를 쓰지 않는다 — Appear는 사라질 때 줄째 바로 빠진다. 그린 날마다 day를 다시 잰다(앱이 며칠 떠 있어도 날이 바뀐다)
export function StudyHint() {
  const { hint, seen } = useSwitch();
  const reduced = useReduced();
  const open = useStudyOpen(); // 공부 층이 홈을 덮고 있나
  const focused = useIsFocused(); // 홈 탭이 앞인가(서재 · 설정 탭 · 위에 쌓인 화면이면 거짓)
  const day = nextMidnightOf(Date.now());
  const visible = hint !== null && hintVisible(hint, day);
  const [kept, setKept] = useState(false); // 빠지는 동안 줄을 남긴다
  const op = useSharedValue(0);
  useEffect(() => {
    // 보인 날 세기 — 홈이 실제로 보일 때만. 같은 날이면 hintSeen이 같은 객체라 그리기 · 쓰기 0
    if (visible && focused && !open) seen(day);
  }, [visible, focused, open, day]);
  useEffect(() => {
    if (visible) setKept(true);
    else if (op.value === 0) {
      setKept(false); // 보인 적 없이 숨김(읽기 전 · 이미 배움 · 3일 끝) — 걸 애니메이션이 없다
      return;
    }
    animateTo(op, visible ? 1 : 0, transitionFor('plate', { reduced, prop: 'opacity' }));
  }, [visible, day]);
  useAnimatedReaction(
    () => op.value === 0,
    (gone, was) => {
      if (gone && was === false) scheduleOnRN(setKept, false); // 다 빠지면 줄째 걷는다
    },
  );
  const style = useAnimatedStyle(() => ({ opacity: op.value }));
  if (!visible && !kept) return null;
  return (
    <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: space[1] }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Txt v="foot" style={{ color: color.text2 }} numberOfLines={1}>
        밀어서 공부
      </Txt>
      <Icon name="arrow.right" size={14} tint={color.text2} />
    </Animated.View>
  );
}

// 끌기 감싸기 — TabScreen이 안쪽 틀을 밖에서 감싸고(홈 · 공부), 정착 덮개도 쓴다. 홈 · 공부 · 덮개가 같은 규칙(오른쪽 + = 공부 쪽)이라 가를 것이 없다.
// 콜백은 usePanGesture({ … }) 안 객체 글자로(worklets 플러그인이 그 자리만 worklet으로 바꾼다) · props를 읽지 않는다 —
// worklet이 props를 잡으면 children(FiberNode)까지 복사하려다 「Cannot copy value of type FiberNode」가 쏟아진다(S0 실측 · 가드)
export function SwitchPan({ children }: { children: ReactElement }) {
  const { p, target, w, t, learn } = useSwitch();
  const start = useSharedValue(0);
  const tx0 = useSharedValue(0);
  const active = useSharedValue(false);
  // 놓는 속도 표본(시안 523 · 538 · 547-548) — 사건에 시각이 없어(RNGH v3) UI 런타임 performance.now()로 잰다.
  // 거리 = 손 댄 자리부터 간 거리 = 활성 뒤 이동 + 활성까지 간 거리(slop). absoluteX끼리 빼지 않는다 — 트랙패드는 커서가 제자리라 0이 된다
  const d0 = useSharedValue(-1); // 손 댄 때(ms) · −1 = 아직(onBegin 없이 온 활성이면 활성 때)
  const bx = useSharedValue(0); // 손 댄 자리(absoluteX)
  const slop = useSharedValue(0); // 활성까지 간 거리 — 손가락이면 약 10 · 트랙패드는 0
  const px = useSharedValue(0); // 마지막 표본의 거리
  const pt = useSharedValue(0); // 마지막 표본 때
  const v = useSharedValue<number | null>(null); // 마지막 표본 창 속도(pt/s) — 없으면 null
  // JS — 안내 배움 저장(손으로 밀어 연 순간만) · 열림 확정. 같은 값이면 가게가 알리지 않는다.
  // 메모한다 — 새 함수면 측정 중 1초 다시 그리기마다 처리기를 풀었다 다시 걸어 그 틈의 놓기(END)가 버려질 수 있다
  const commit = useCallback((to: 0 | 1, learned: boolean) => {
    if (learned) learn();
    studySwitch.set(to === 1);
  }, [learn]);
  const pan = usePanGesture({
    activeOffsetX: [-SWITCH_SLOP, SWITCH_SLOP], // 두 방향 다 받는다 — 활성된 손은 시작한 자리 누름을 취소한다(REQ-563). failOffsetX는 두지 않는다
    failOffsetY: [-SWITCH_SLOP, SWITCH_SLOP], // 세로로 먼저 10pt면 스크롤 몫
    enableTrackpadTwoFingerGesture: true,
    // 닿는 순간 정착을 멈춘다 — 정착 도중 다시 잡아도 활성 문턱 동안 손가락 밑에서 미끄러지지 않는다
    onBegin: (e) => {
      cancelAnimation(p);
      active.value = false;
      d0.value = performance.now();
      bx.value = e.absoluteX;
      px.value = 0;
      pt.value = d0.value;
      v.value = null;
    },
    // onBegin 없이 오는 활성도 여기서 잡는다 · tx0 = 활성 때 이동(iOS는 0으로 되돌려 주지만 기대지 않는다)
    onActivate: (e) => {
      cancelAnimation(p);
      start.value = p.value;
      tx0.value = e.translationX;
      active.value = true;
      if (d0.value < 0) {
        d0.value = performance.now();
        bx.value = e.absoluteX;
        px.value = 0;
        pt.value = d0.value;
        v.value = null;
      }
      slop.value = e.absoluteX - bx.value;
    },
    onUpdate: (e) => {
      p.value = progressOf(start.value, e.translationX, tx0.value, w.value);
      const now = performance.now();
      const x = e.translationX - tx0.value + slop.value;
      if (now - pt.value >= SAMPLE_MS) {
        v.value = ((x - px.value) / (now - pt.value)) * 1000;
        px.value = x;
        pt.value = now;
      }
    },
    // 활성됐던 손만 온다 · 끊긴 손(canceled)도 여기로 온다
    onDeactivate: (e) => {
      const now = performance.now();
      const x = e.translationX - tx0.value + slop.value;
      // 공부 쪽(오른쪽)이 + · 끊긴 손은 0 → 놓은 자리로 · UIKit 속도는 쓰지 않는다(시안 규칙이 이긴다 — 결정 5)
      const toward = releaseVelocity(!e.canceled, now - pt.value, now - d0.value, v.value, (x / Math.max(1, now - d0.value)) * 1000);
      const to = switchTarget(p.value, toward);
      target.value = to;
      // p 속도 = 속도 / 폭 · 시작 = 목표면 reanimated가 건너뛴다(홈 오→왼 손 = 0 → 0)
      animateTo(p, to, t, w.value > 0 ? toward / w.value : 0);
      scheduleOnRN(commit, to, learnedBy(start.value, to));
    },
    // 늘 마지막 — 활성 없이 끝난 손(누름 · 세로 스크롤 · 덮개를 그냥 누른 손)이 멈춰 세운 정착만 다시 건다
    onFinalize: () => {
      if (!active.value && p.value !== target.value) animateTo(p, target.value, t);
      active.value = false;
      d0.value = -1;
    },
  });
  return <GestureDetector gesture={pan}>{children}</GestureDetector>;
}
