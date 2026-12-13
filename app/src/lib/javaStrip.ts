// 서버 String.strip() 흉내 — 잎 모듈(다른 lib을 import하지 않는다 · 순환 방지, 여백 채팅 PR-2 리뷰).

// Java Character.isWhitespace 집합 — 서버 Story.edit의 String.strip()이 걷는 글자. JS trim()과 다르다:
// 줄바꿈 없는 공백(U+00A0 · U+2007 · U+202F)과 BOM(U+FEFF)은 남기고, U+001C~U+001F는 걷는다(A1 리뷰 11 — 검증자 JDK 25 실측).
const JAVA_WS = '[\\t\\n\\u000B\\f\\r\\u001C-\\u001F \\u1680\\u2000-\\u2006\\u2008-\\u200A\\u2028\\u2029\\u205F\\u3000]';
const JAVA_STRIP = new RegExp(`^${JAVA_WS}+|${JAVA_WS}+$`, 'g');

/** 서버 String.strip()과 같은 결과. */
export function javaStrip(s: string): string {
  return s.replace(JAVA_STRIP, '');
}
