#!/usr/bin/env node
// iOS 빌드 · 제출용 eas-cli — npx eas-cli 대신 쓴다.
//   node app/scripts/eas-cli.js build --platform ios --profile production --auto-submit
// eas-cli는 Apple 토큰 수명을 한도인 1200초로 꽉 채운다. PC 시계가 1~2초만 빨라도 Apple이 401로 거절해
// 임시 폴더에 깐 사본의 수명만 1140초로 줄여 실행한다(expo/eas-cli#4623 — 안 고친 채 닫힘 · 28.5.0도 그대로).
'use strict';

const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const VERSION = '24.11.0'; // publish-update.sh와 같은 판

function shortenJwt(source) {
  const found = source.match(/const jwtDurationSeconds = (?:1200|1140);/g) ?? [];
  if (found.length !== 1) {
    throw new Error(`eas-cli의 jwtDurationSeconds 줄이 ${found.length}곳이에요(1곳이어야 함) — 도구가 바뀌었는지 보고 이 스크립트를 고쳐 주세요`);
  }
  return source.replace(found[0], 'const jwtDurationSeconds = 1140;');
}

function main() {
  const dir = path.join(os.tmpdir(), `hootnote-eas-cli-${VERSION}`);
  fs.mkdirSync(dir, { recursive: true });
  execSync(`npm install --no-audit --no-fund --loglevel=error --prefix "${dir}" eas-cli@${VERSION}`, { stdio: 'inherit' });

  const cli = path.join(dir, 'node_modules', 'eas-cli');
  const auth = path.join(cli, 'build', 'credentials', 'ios', 'appstore', 'authenticate.js');
  fs.writeFileSync(auth, shortenJwt(fs.readFileSync(auth, 'utf8')));
  console.log(`eas-cli ${VERSION} · Apple 토큰 수명 1140초`);

  const run = spawnSync(process.execPath, [path.join(cli, 'bin', 'run'), ...process.argv.slice(2)], {
    cwd: path.join(__dirname, '..'),
    stdio: 'inherit',
  });
  if (run.error) throw run.error;
  process.exit(run.status ?? 1);
}

module.exports = { shortenJwt };
if (require.main === module) main();
