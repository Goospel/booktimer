// 내보내기(v1 REQ-37) — 제목 + 빈 줄 + 본문뿐. 질문 기록은 받지도 않는다(내보내는 글은 전부 사람이 쓴 글 — R-12).
import { Share } from 'react-native';

export function buildExport(d: { title: string | null; body: string }): string {
  const title = d.title?.trim() ?? '';
  return title === '' ? d.body : `${title}\n\n${d.body}`;
}

/**
 * 쪽지 내보내기(C8 · J78) — 옮긴 문장(있으면 「…」 + 『책』 · 저자 줄) + 빈 줄 + 생각. AI 질문 · 설명은 받지도 않는다(v1 그대로).
 * 책 줄은 서버 quoteSource 스냅샷 — 옮긴 문장이 없으면 책 줄도 없다.
 */
export function buildNoteExport(n: { quote: string | null; quoteSource: string | null; text: string }): string {
  const quote = n.quote?.trim() ?? '';
  const head = quote === '' ? null : [`「${quote}」`, n.quoteSource?.trim()].filter(Boolean).join('\n');
  return buildExport({ title: head, body: n.text }).trimEnd();
}

/** 책 줄 — 서버 Story.sourceLine과 같은 꼴(바꾸면 함께). 저장이 아직 안 돼 서버 quoteSource가 없을 때 책 쪽지가 쓴다. */
export function bookSourceLine(b: { title: string; author: string | null }): string {
  return `『${b.title}』${b.author ? ` · ${b.author}` : ''}`;
}

export const APP_STORE_URL = 'https://apps.apple.com/kr/app/id6824505237'; // eas.json submit.ascAppId
export const CREDIT_KEY = 'export.credit'; // '1' = 켬. 기기 설정(계정과 무관)

/** 출처 줄(1.4.0 · 설계 2026-12-16 §5.7) — 공유 시트로 내보낼 때만 붙인다(옮겨 담기엔 안 붙는다 — REQ-13). 꺼져 있으면 글 그대로. 글 앞 공백 · 들여쓰기는 건드리지 않는다(인용 들여쓰기) */
export function withCredit(text: string, on: boolean): string {
  if (!on) return text;
  const credit = `— Hootnote에서 씀\n${APP_STORE_URL}`;
  return text.trim() === '' ? credit : `${text.trimEnd()}\n\n${credit}`;
}

/** 칸은 부르는 쪽이 넘긴다(AsyncStorage) — 이 파일은 옮겨 담기(marginSave)도 쓰므로 네이티브 모듈을 끌어오지 않는다(jest에서 그 시험들이 깨진다) */
export async function creditOn(store: { getItem(k: string): Promise<string | null> }): Promise<boolean> {
  return (await store.getItem(CREDIT_KEY)) === '1';
}

/** 공유 시트가 「보냄」을 돌려줄 때만 내보낸 표시를 남긴다 — 시트를 연 것만으로는 아니다(비평 1-5). */
export function shouldMarkExported(r: { action: string }): boolean {
  return r.action === Share.sharedAction;
}
