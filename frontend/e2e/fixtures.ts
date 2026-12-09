import { test as base, expect } from '@playwright/test';

/** REQ-623 — 페이지 오류 · console.error · 5xx 응답이 하나라도 있으면 그 시험을 실패시킨다(화면이 우연히 맞아도). */
export const test = base.extend<{ watchErrors: void }>({
  watchErrors: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (e) => problems.push(`pageerror: ${e.name}: ${e.message}`));
      page.on('console', (m) => {
        // 자원 실패는 아래 response가 상태로 잡는다(4xx는 의도된 경우가 있어 세지 않는다).
        if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`console.error: ${m.text()}`);
      });
      page.on('response', (r) => {
        if (r.status() >= 500) {
          problems.push(`http ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname} rid=${r.headers()['x-request-id'] ?? '-'}`);
        }
      });
      await use();
      expect(problems, '페이지 오류·콘솔 오류·5xx 응답이 없어야 한다').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
