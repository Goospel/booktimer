// 나중에 나타나는 칸(언어 3.3 손가락 순서 ⑤ — 안 읽은 날 읽기 시작 → 다이얼 · 연속 칸이 opacity로 나타난다 · U3b 리뷰).
// 화면이 처음 그려질 때는 그 자리 그대로, 이미 그려진 뒤에 생기면 판 스프링 opacity(줄이기면 150ms linear). 사라질 때는 줄째 바로 빠진다(REQ-453).
import { type ReactNode, useEffect, useRef } from 'react';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { animateTo, useReduced } from '../../lib/animate';
import { transitionFor } from '../../lib/motion';

/** 이 부품이 ready로 한 번 그려진 뒤인가 — 그 뒤에 생기는 칸만 Appear가 움직인다 */
export function useDrawn(ready = true): boolean {
  const drawn = useRef(false);
  useEffect(() => {
    if (ready) drawn.current = true;
  }, [ready]);
  return drawn.current;
}

export function Appear({ late, children }: { late: boolean; children: ReactNode }) {
  const reduced = useReduced();
  const op = useSharedValue(late ? 0 : 1);
  useEffect(() => {
    animateTo(op, 1, transitionFor('plate', { reduced, prop: 'opacity' }));
  }, []);
  const style = useAnimatedStyle(() => ({ opacity: op.value }));
  return <Animated.View style={style}>{children}</Animated.View>;
}
