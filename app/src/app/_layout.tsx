import AsyncStorage from '@react-native-async-storage/async-storage';
import { SplashScreen, Stack } from 'expo-router';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { AppState, LogBox, useColorScheme, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

// 앱 시작 때 위젯·Live Activity 레이아웃을 등록한다(보충 REQ-03 「위젯 레이아웃」).
import '../../widgets/ReadingWidget';
import '../../widgets/ReadingActivity';
import { session } from '../api/client';
import { startSlotSync } from '../lib/draftMigrate';
import { startIap } from '../lib/iap';
import { pending } from '../lib/measureLedger';
import { flushMeasures, measureStore, RETRY_MS } from '../lib/measureSync';
import { studySwitch } from '../lib/studySwitch';
import { startSurfaceSync, stopSurfaceSync } from '../lib/surfaceSync';
import { clearSurfaces } from '../lib/surfaces';
import { logFontReport } from '../theme/fontCheck';
import { useAppFonts } from '../theme/fonts';
import { color, font, palette } from '../theme/tokens';

// 개발 빌드 Metro 로그에 내장 Plex 등록을 한 줄로 찍는다(D0 U-265 ① — '[fonts] ok 4/4'). 운영 빌드는 아무것도 하지 않는다
logFontReport();

// 스킴 둘째 칸(구글 역순 클라이언트 ID) 탓에 expo-linking이 시작마다 「multiple possible URI schemes」 경고를 낸다 —
// 첫 칸(앱 스킴)을 쓰는 것이 맞으므로 개발 화면의 노란 막대만 숨긴다(PR-L 설계 §3.7).
LogBox.ignoreLogs(['Linking found multiple possible URI schemes']);

// 스플래시 모듈(PR-L — expo-splash-screen)이 미색 올빼미 화면을 붙잡고 있다가 준비(글꼴 · 세션)되면 걷는다.
SplashScreen.preventAutoHideAsync();

const stacked = {
  headerShown: true,
  // 머리 모델 하나 — 유리 캡슐(확정 그림). iOS 버전과 무관하게 내용은 머리 밑 y=0부터, 화면이 useHeaderHeight로 띄운다
  headerTransparent: true,
  title: '',
  headerBackButtonDisplayMode: 'minimal',
  headerTintColor: color.ink,
  headerTitleStyle: { fontFamily: font.sans600, fontSize: 17 }, // 내비 제목 17 600(언어 1.7-27)
  contentStyle: { backgroundColor: color.bg },
} as const;

export default function RootLayout() {
  const fontsOk = useAppFonts(); // 실패해도 참 — 빈 화면에 멈추지 않는다(REQ-55)
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';

  // 루트 뷰 · 창 바탕을 지금 모드의 bg로 — 회전 · 화면 분할 가장자리에 밝은 면이 없게(REQ-469). 설정 파일 값은 라이트뿐이라 다크는 여기서 칠한다
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(palette[scheme].bg);
  }, [scheme]);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => startIap(), []); // 응원(· 1.4.1 모임) 거래 — 로그인과 무관하게 켤 때 한 번 훑고 갱신을 듣는다(REQ-06)

  useEffect(() => {
    session.token().then(
      (t) => setSignedIn(t !== null),
      () => setSignedIn(false),
    );
    // 로그인 · 401이 화면 틀을 바꾼다. 로그인 화면이 되면(로그아웃 · 탈퇴 · 401) 예약 알림 · LA · 위젯을 비운다 — 초안은 남긴다(PR-I §8-15)
    // 측정 가게는 메모리만 닫는다 — 디스크 칸은 남아 같은 사용자가 다시 로그인하면 쓴다(로그아웃 · 탈퇴는 그 전에 칸을 지웠다 — REQ-364)
    return session.subscribe((v) => {
      setSignedIn(v);
      if (!v) {
        stopSurfaceSync();
        void measureStore.close();
        void clearSurfaces();
        studySwitch.set(false); // 다음 로그인은 홈에서 시작한다(REQ-574)
      }
    });
  }, []);

  // 로그인된 채 켜지면(또는 로그인하면) 한 번 — 측정 가게(마지막 대시보드 — 오프라인으로 켜도 홈이 그려진다, REQ-362)를 열고
  // 위젯 · LA · 알림 맞추기를 켜고, 앱이 꺼져 남은 끝난 측정을 마감 문으로 보낸다(REQ-359). 옛 글 화면의 기기 칸을 쪽지로 옮기고,
  // 앱이 꺼져 남은 새 쪽지 칸을 보낸다(J5 · J100). 화면을 막지 않는다 — 실패한 칸은 남아 다음 실행에 다시 간다.
  useEffect(() => {
    if (!signedIn) return;
    void session.userId().then(
      async (userId) => {
        if (userId === null) return;
        await measureStore.open(AsyncStorage, userId);
        startSurfaceSync();
        void flushMeasures().catch(() => undefined);
        return startSlotSync(AsyncStorage, userId);
      },
      () => undefined,
    );
  }, [signedIn]);

  // 보낼 측정이 있고 앱이 앞에 있으면 20초마다 보낸다(REQ-359 — 역에 서는 동안 한 번은 걸리게). 루트라 여백 쓰기처럼 탭을 덮는 화면에서도 돈다.
  // 대시보드는 읽지 않는다(보내기만 — 화면은 다음 포커스 · 앞으로 올 때 읽는다)
  useEffect(() => {
    if (!signedIn) return;
    const id = setInterval(() => {
      const s = measureStore.get();
      if (AppState.currentState === 'active' && s && pending(s.ledger).length > 0) void flushMeasures().catch(() => undefined);
    }, RETRY_MS);
    return () => clearInterval(id);
  }, [signedIn]);

  const ready = fontsOk && signedIn !== null;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: color.bg }} />;
  // 머리의 라이트 · 다크는 내비 테마를 따르는데 이 앱엔 테마가 없어 늘 light였다 — 지금 모드를 넘긴다(다크 제목이 바탕에 묻히던 것 · 12-06).
  // 보이는 동안 모드를 바꿀 때 머리가 바로 따라가는지는 기기로 안 봤다(코드 경로상 따라간다 — 리뷰 판독)
  const head = { ...stacked, headerUserInterfaceStyle: scheme } as const;
  // 제스처 뿌리 — 홈 ↔ 공부 밀어 바꾸기(REQ-572 · iOS는 View + 맥락뿐이라 새 빌드 0)
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
        <Stack.Protected guard={signedIn}>
          {/* 제목은 화면에 안 보이고 뒤로 기록 메뉴 · VoiceOver에만 쓰인다 — 없으면 route 이름 「(tabs)」가 뜬다(U-60) */}
          <Stack.Screen name="(tabs)" options={{ title: 'Hootnote' }} />
          {/* 쌓는 화면(PR-G · PR-H) — 탭을 덮는다. 뒤로 단추는 갈매기만(「(tabs)」 글자 방지 — U-60) */}
          <Stack.Screen name="add" options={head} />
          <Stack.Screen name="book/[id]" options={head} />
          {/* 쪽지(책생글 A1) — 화면이 머리 가운데 책 제목(책 없는 쪽지는 「책 없는 여백」) · 오른쪽 「내보내기」를 단다 */}
          <Stack.Screen name="margin/[bookId]" options={head} />
          {/* 공부 필기(2026-12-21) — 화면이 머리 가운데 책 제목 · 오른쪽 「목록」을 단다 */}
          <Stack.Screen name="notes/[bookId]" options={head} />
          {/* 계정 삭제(PR-I — 결정 A ① 쌓는 화면) */}
          <Stack.Screen name="account-delete" options={head} />
          {/* 개발자 응원하기(1.4.0 — 설정 「안내」 맨 끝에서 연다 · 제목은 화면이 단다) */}
          <Stack.Screen name="tip" options={head} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)/login" />
        </Stack.Protected>
      </Stack>
    </GestureHandlerRootView>
  );
}
