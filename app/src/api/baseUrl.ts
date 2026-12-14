// API 주소 — 바이너리(네이티브 번들 ID)로 고른다(시험 환경 설계 2026-12-14). Metro env · __DEV__가 아닌 이유는 kakaoKeyFor와 같다:
// 릴리스 모드 Metro(--no-dev)도 개발 바이너리다. 개발 바이너리는 PC 시험 서버만 부르고 운영 주소는 거부한다(T-276).
import { DEV_BUNDLE_ID } from '../lib/auth/keys';

export const PROD_API = 'https://booktimer.app';
// 운영 호스트(Caddyfile 사이트 주소: booktimer.app · www · booktimer.click · www). URL()을 쓰지 않는다 — RN 런타임 URL 구현이
// jest(node)와 달라 테스트만 통과하는 가짜 green이 될 수 있다.
const PROD_HOST = /^(?:[^.]+\.)*booktimer\.(?:app|click)$/i;

export function apiBaseFor(bundleId: string | null | undefined, envUrl: string | undefined, hostUri: string | undefined): string | null {
  if (bundleId !== DEV_BUNDLE_ID) return PROD_API; // 출시 바이너리: env를 보지 않는다
  if (envUrl) {
    const host = /^https?:\/\/([^/:?#]+)/i.exec(envUrl)?.[1];
    return host && !PROD_HOST.test(host) ? envUrl.replace(/\/+$/, '') : null; // 운영 · 꼴 모름 = 거부
  }
  return hostUri ? `http://${hostUri.replace(/:\d+$/, '')}:8080` : null; // Metro를 띄운 PC = 시험 서버. 없으면 운영으로 떨어지지 않는다
}

/** 개발 바이너리만 Metro에 한 줄(REQ-04 — 「어디에 붙었나」 양성 대조). 주소는 토큰이 아니지만 client.ts는 로그인 경로 파일이라(REQ-174 가드 — console 인자는 리터럴만) 여기서 찍는다 */
export function logBase(bundleId: string | null | undefined, base: string | null): void {
  if (bundleId === DEV_BUNDLE_ID) console.log(`[api] base ${base ?? 'none — Metro 주소를 못 찾아 요청을 막는다'}`);
}
