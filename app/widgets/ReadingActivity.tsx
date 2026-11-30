import { HStack, Image, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, frame, lineLimit, monospacedDigit, multilineTextAlignment, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';

// v1 §4.10. lower = 시작 시각, upper = 상한(시작 + 6시간 10분 — app/src/lib/liveActivity.ts activityTimes). 숫자(ms)로 넘긴다.
export type ReadingActivityProps = {
  bookTitle: string;
  lowerMs: number;
  upperMs: number;
  /** 없으면 독서 — 옛 JS가 띄운 활동은 독서만이었다(범위 보충 REQ-106) */
  mode?: 'reading' | 'study';
};

// 시각 보충 §5.3 — 잠금화면 배경을 칠하지 않는다(색 리터럴 0 — REQ-60) · 여백 14 · 글자는 시스템 계층색.
// 상한을 넘겨 stale이면 시간을 secondary로 낮추고 한 줄을 더한다(OS는 스스로 흐리게 하지 않았다 — v1 U-01).
// Live Activity는 app.config의 widgets[]에 넣지 않는다(문서 — 넣으면 빌드 실패).
// 개편 U8(언어 3.12 · 1.13 LA2 · LA4) — 배너 가로 한 줄: [활동 아이콘 · 상태 → 제목] ↔ 시계(가장 크다). 상태 점 0 — 그 자리는 활동 아이콘(세 자리 같은 심벌).
const ReadingActivity = (props: ReadingActivityProps, environment: LiveActivityEnvironment) => {
  'widget';
  const lower = new Date(props.lowerMs);
  const upper = new Date(props.upperMs);
  const stale = environment.isStale === true;
  const primary = foregroundStyle({ type: 'hierarchical', style: 'primary' });
  const secondary = foregroundStyle({ type: 'hierarchical', style: 'secondary' });
  const caption = [font({ textStyle: 'caption' }), secondary];
  const study = props.mode === 'study';
  const icon = study ? 'graduationcap' : 'book.closed';
  return {
    banner: (
      <VStack alignment="leading" spacing={4} modifiers={[padding({ all: 14 })]}>
        <HStack alignment="lastTextBaseline" spacing={12}>
          <VStack alignment="leading" spacing={4} modifiers={[frame({ maxWidth: Infinity, alignment: 'leading' })]}>
            <HStack spacing={6}>
              <Image systemName={icon} modifiers={caption} />
              <Text modifiers={caption}>{study ? '공부 중' : '읽는 중'}</Text>
            </HStack>
            {props.bookTitle ? <Text modifiers={[font({ textStyle: 'headline' }), lineLimit(1), primary]}>{props.bookTitle}</Text> : null}
          </VStack>
          <Text
            timerInterval={{ lower, upper }}
            countsDown={false}
            pauseTime={upper}
            modifiers={[font({ textStyle: 'largeTitle', weight: 'medium' }), monospacedDigit(), multilineTextAlignment('trailing'), stale ? secondary : primary]}
          />
        </HStack>
        {stale ? <Text modifiers={caption}>6시간이 지나 자동으로 멈췄어요</Text> : null}
      </VStack>
    ),
    compactLeading: <Image systemName={icon} />,
    // 오른쪽 맞춤 — 시계가 자리 수를 늘려도 숫자가 캡슐 끝에 붙는다(LA1b · 실제 폭은 U-261)
    compactTrailing: (
      <Text
        timerInterval={{ lower, upper }}
        countsDown={false}
        pauseTime={upper}
        modifiers={[font({ textStyle: 'subheadline', weight: 'semibold' }), monospacedDigit(), multilineTextAlignment('trailing')]}
      />
    ),
    minimal: <Image systemName={icon} />,
  };
};

export default createLiveActivity('ReadingActivity', ReadingActivity);
