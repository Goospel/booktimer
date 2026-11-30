// 표지 씻김색(언어 2절 · 계획 D10 · REQ-472) — 천 표지 = 표지 색 · 사진 표지 = expo-image 블러해시 1×1의 평균색 · 못 구하면 바탕 색조.
// 평균색은 세션 동안 모듈 Map에 둔다(서재가 표지를 그릴 때 먼저 구해 책 화면 · 맥락 메뉴가 바로 쓴다). 색 값은 theme/wash만 만든다(REQ-54).
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';

import { coverColor } from '../theme/cover';
import type { Scheme } from '../theme/tokens';
import { blurhashAverage, neutralWash, washOf } from '../theme/wash';

type CoverBook = { title: string; coverUrl: string | null };

const known = new Map<string, string | null>(); // 사진 주소 → 평균색(못 구하면 null)
const asked = new Map<string, Promise<string | null>>();

/** average: 사진 평균색(undefined = 아직 · null = 못 구함) */
export function coverWash(book: CoverBook | null, scheme: Scheme, average: string | null | undefined): string {
  if (book && !book.coverUrl) return washOf(coverColor(book.title), scheme);
  return average ? washOf(average, scheme) : neutralWash(scheme);
}

/** 같은 주소는 한 번만 묻는다 — 실패 · null · 깨진 글은 null */
export function averageOf(url: string): Promise<string | null> {
  let p = asked.get(url);
  if (!p) {
    p = Image.generateBlurhashAsync(url, [1, 1]).then(blurhashAverage, () => null);
    void p.then((a) => known.set(url, a));
    asked.set(url, p);
  }
  return p;
}

export function useCoverTone(book: CoverBook | null): string {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const url = book?.coverUrl ?? null;
  const [, bump] = useState(0);
  useEffect(() => {
    if (!url || known.has(url)) return;
    let live = true;
    void averageOf(url).then(() => live && bump((n) => n + 1));
    return () => {
      live = false;
    };
  }, [url]);
  return coverWash(book, scheme, url ? known.get(url) : undefined);
}
