// 탭 골격(시각 보충 §1.3 · §3) — 시스템 NativeTabs. iOS 아이콘(sf)은 react-native-screens가 그려 expo-symbols가 필요 없다(§0.2-5 · U-37).
// U3b: 아래로 스크롤하면 탭 바가 원으로 준다(시스템 — onScrollDown) · 측정 중(독서 · 공부)일 때만 액세서리를 단다(REQ-477 — 측정 전엔 없다, 진입 직후 덮는 것 0).
import { NativeTabs } from 'expo-router/native-tabs';

// 공부는 탭이 아니라 홈 왼쪽의 층이다(공부 전환 설계 2026-12-04 · REQ-560) — 덮개는 NativeTabs의 형제(TabsHost는 자식으로 탭 화면 · 액세서리만 받는다).
import { Accessory, useMeasureAccessory } from '../../components/Accessory';
import { Study } from '../../components/Study';
import { StudySwitch } from '../../components/StudySwitch';
import { color } from '../../theme/tokens';

export default function TabsLayout() {
  const acc = useMeasureAccessory();
  return (
    <StudySwitch study={<Study />}>
      <NativeTabs tintColor={color.ink} minimizeBehavior="onScrollDown">
        {acc ? (
          <NativeTabs.BottomAccessory>
            <Accessory acc={acc} />
          </NativeTabs.BottomAccessory>
        ) : null}
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Icon sf="house" />
          <NativeTabs.Trigger.Label>홈</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="library">
          <NativeTabs.Trigger.Icon sf="books.vertical" />
          <NativeTabs.Trigger.Label>서재</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="settings">
          <NativeTabs.Trigger.Icon sf="gearshape" />
          <NativeTabs.Trigger.Label>설정</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      </NativeTabs>
    </StudySwitch>
  );
}
