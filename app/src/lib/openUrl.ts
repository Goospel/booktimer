// 링크 열기 — 거부(열 앱 없음 · 선언 안 한 스킴 · 잘못된 주소)를 받아 false로 돌린다.
// 안 받으면 개발 빌드에 빨간 알림 `Unable to open URL…`이 뜬다(D1 기기 2026-11-30). canOpenURL은 쓰지 않는다 — 선언하지 않은 스킴에 거짓이다.
import { Linking } from 'react-native';

export async function openUrl(url: string, open: (u: string) => Promise<unknown> = (u) => Linking.openURL(u)): Promise<boolean> {
  try {
    await open(url);
    return true;
  } catch {
    return false;
  }
}
