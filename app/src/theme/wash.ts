// 씻김 — 책 화면 머리 · 맥락 메뉴 미리보기의 「책 색 방」(언어 2절 · 1.2.2). 표지 색을 같은 색상각 그대로 OKLCH 명도 · 채도만 바꾼다:
// 라이트 L 0.915 · C ≤ 0.024(바탕 0.933보다 조금 어둡고 옅게 — 밝으면 안내 상자로 읽힌다) · 다크 L 0.235 · C ≤ 0.045(바탕보다 밝은 방).
// 사진 표지는 블러해시 1×1의 평균색(DC)을 넣는다(계획 D10 · REQ-472). 바탕 색조 · 블러해시 해독이 hex를 다뤄 theme/ 안에 둔다(REQ-54).
import { palette, type Scheme } from './tokens';

const WASH: Record<Scheme, { L: number; C: number }> = { light: { L: 0.915, C: 0.024 }, dark: { L: 0.235, C: 0.045 } };

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toByte = (c: number) => Math.round(Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)) * 255);
const hexOf = (rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;

function oklab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function fromOklab(L: number, a: number, b: number): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return hexOf([
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(toByte));
}

/** OKLCH(명도 L · 채도 C · 색상각 h°) — 테스트가 씻김의 명도 · 채도 · 색상각을 잰다 */
export function oklchOf(hex: string) {
  const [L, a, b] = oklab(hex);
  return { L, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

/** 색상각은 그대로 · 명도 L · 채도는 cMax까지 */
export function washAt(hex: string, L: number, cMax: number): string {
  const [, a, b] = oklab(hex);
  const C = Math.hypot(a, b);
  const k = C > cMax ? cMax / C : 1;
  return fromOklab(L, a * k, b * k);
}

export function washOf(hex: string, scheme: Scheme): string {
  return washAt(hex, WASH[scheme].L, WASH[scheme].C);
}

/** 바탕 색조 씻김(사진 평균색을 못 구했을 때) — bg를 같은 함수에 넣은 값 */
export function neutralWash(scheme: Scheme): string {
  return washOf(palette[scheme].bg, scheme);
}

const B83 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';

export function decode83(s: string): number {
  return [...s].reduce((v, c) => v * 83 + B83.indexOf(c), 0);
}

/** 블러해시의 평균색(DC — 크기 1자 · 최댓값 1자 다음 4자, sRGB 정수) → #RRGGBB. 6자 미만 · 표 밖 글자는 null */
export function blurhashAverage(hash: string | null | undefined): string | null {
  if (!hash || hash.length < 6 || [...hash].some((c) => !B83.includes(c))) return null;
  const v = decode83(hash.slice(2, 6));
  return hexOf([v >> 16, (v >> 8) & 255, v & 255]);
}
