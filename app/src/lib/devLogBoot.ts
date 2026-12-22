// 개발 빌드 로그 중계를 켠다 — 운영 번들에선 __DEV__가 false로 접혀 이 require째 빠진다(중계 REQ-10 · U-627).
// 다른 파일은 devLogRelay를 가져오지 않는다(__guards__/devLogRelay.test.ts).
if (__DEV__) require('./devLogRelay').installDevLogRelay();
