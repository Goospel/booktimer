import { test, expect } from './fixtures';

// 픽스처 자기시험 — 서버 없이 돈다(page.setContent · page.route). 양성 대조군 셋(test.fail) + 깨끗한 하나.
test.describe('REQ-623 · 오류 듣기 픽스처', () => {
  test('REQ-623 · 페이지 스크립트 예외가 나면 실패한다', async ({ page }) => {
    test.fail();
    const seen = page.waitForEvent('pageerror'); // 사건이 실제로 온 뒤 끝나게(픽스처 리스너가 먼저 등록돼 있다)
    await page.setContent('<script>throw new Error("selftest-pageerror")</script>');
    await seen;
  });
  test('REQ-623 · console.error가 찍히면 실패한다', async ({ page }) => {
    test.fail();
    const seen = page.waitForEvent('console');
    await page.setContent('<script>console.error("selftest-console")</script>');
    await seen;
  });
  test('REQ-623 · 5xx 응답을 받으면 실패한다', async ({ page }) => {
    test.fail();
    await page.route('http://selftest.invalid/**', (r) => r.fulfill({ status: 503, body: 'x' }));
    await page.goto('http://selftest.invalid/boom');
  });
  test('REQ-623 · 오류가 없으면 통과한다', async ({ page }) => {
    await page.setContent('<p>ok</p>');
    await expect(page.locator('p')).toHaveText('ok');
  });
});
