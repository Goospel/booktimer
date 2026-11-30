import { openUrl } from './openUrl';

// D1 기기(2026-11-30) — `void Linking.openURL(…)`의 거부를 아무도 받지 않아 개발 빌드에 빨간 알림(`Unable to open URL…`)이 떴다.
// openUrl은 거부를 받아 false로 돌린다 — 부르는 화면이 조용히 넘어가거나(링크) 알림 띠를 띄운다(문의 메일).

test('D1 · openUrl — 열리면 true · 거부되면 던지지 않고 false · 받은 주소를 그대로 넘긴다', async () => {
  const seen: string[] = [];
  const ok = (u: string) => (seen.push(u), Promise.resolve());
  const no = () => Promise.reject(new Error('Unable to open URL: mailto:x'));
  await expect(openUrl('https://booktimer.app/privacy', ok)).resolves.toBe(true);
  await expect(openUrl('mailto:x', no)).resolves.toBe(false);
  expect(seen).toEqual(['https://booktimer.app/privacy']);
});

test('D1 · openUrl — 여는 쪽이 동기로 던져도(잘못된 주소 검사) false', async () => {
  const bad = (): Promise<void> => {
    throw new Error('Invalid URL');
  };
  await expect(openUrl('', bad)).resolves.toBe(false);
});
