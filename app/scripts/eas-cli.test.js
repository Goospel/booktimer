// Apple 401 가드 — SOURCE는 2026-12-25 빌드를 다섯 번 막은 eas-cli authenticate.js의 그 줄들이다.
const { shortenJwt } = require('./eas-cli');

const SOURCE = [
  '    const jwtDurationSeconds = 1200; // 20 minutes',
  '                    duration: jwtDurationSeconds,',
].join('\n');

test('토큰 수명을 1140초로 줄이고 나머지는 그대로 둔다', () => {
  expect(shortenJwt(SOURCE)).toBe(SOURCE.replace('1200', '1140'));
});

test('이미 줄인 사본은 그대로 둔다(다시 돌려도 된다)', () => {
  const once = shortenJwt(SOURCE);
  expect(shortenJwt(once)).toBe(once);
});

test('고칠 줄이 한 곳이 아니면 멈춘다 — 안 고친 도구로 빌드하지 않는다', () => {
  expect(() => shortenJwt(SOURCE.replace('1200', '20 * 60'))).toThrow('jwtDurationSeconds');
  expect(() => shortenJwt(`${SOURCE}\n${SOURCE}`)).toThrow('jwtDurationSeconds');
});
