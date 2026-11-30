// 표지 세로 조판 짜임(언어 1.7.1 · REQ-456) — 순수. 크기와 무관하게 짠다(모든 치수가 폭 w에 비례 — Cover.tsx가 scale × w로 그린다).
// 시안 G-shelf.dc.html 381-407행(coverClean · colLen · coverCols · coverLayout)을 옮겼다.

/** 한 단 — chars는 위에서 아래로 쌓을 글자, spaces는 「그 글자 앞에 0.3자 칸」이 있는 chars 자리 */
export interface CoverColumn {
  chars: string[];
  spaces: number[];
}
/** columns[0]이 오른쪽 첫 단(단은 오른쪽부터 왼쪽으로) · scale = 글자 크기 ÷ 표지 폭 */
export interface CoverLayout {
  columns: CoverColumn[];
  scale: 0.2 | 0.16 | 0.4;
}

const SPACE = 0.3; // 단 안 띄어쓰기 = 0.3자(개정 1 S1 — 1자 칸이면 낱말이 따로 읽힌다)

/** 표지에만 쓰는 정리 — 끝의 괄호 꼬리를 빼고 글자 · 숫자 · 띄어쓰기만 */
const clean = (t: string) =>
  (t ?? '').replace(/\s*\([^)]*\)\s*$/, '').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

/** 단 길이 = 글자 수 + 띄어쓰기 수 × 0.3(소수 첫째 자리) */
export function columnLength(s: string): number {
  const chars = Array.from(s.replace(/ /g, '')).length;
  return Math.round((chars + (s.split(' ').length - 1) * SPACE) * 10) / 10;
}

/** 띄어쓰기에서만 끊고(낱말이 한 단보다 길면 그 안에서 max자로) 단 수 최소 → 가장 긴 단 최소 → 같으면 앞 단을 길게 */
function columnsOf(title: string, max: number, maxCols: number): string[] | null {
  const toks: { t: string; join: string }[] = [];
  title.split(' ').forEach((w, wi) => {
    const g = Array.from(w);
    for (let i = 0; i < g.length; i += max) toks.push({ t: g.slice(i, i + max).join(''), join: i === 0 && wi > 0 ? ' ' : '' });
  });
  let best = null as { cols: string[]; lens: number[] } | null; // as — 닫힌 함수 안 대입을 TS가 null로 좁히지 않게
  const better = (lens: number[], b: number[]) => {
    if (lens.length !== b.length) return lens.length < b.length;
    const [m, bm] = [Math.max(...lens), Math.max(...b)];
    if (m !== bm) return m < bm;
    for (let i = 0; i < lens.length; i++) if (lens[i] !== b[i]) return lens[i] > b[i];
    return false;
  };
  const walk = (i: number, cols: string[]) => {
    if (cols.length > maxCols) return;
    if (i === toks.length) {
      const lens = cols.map(columnLength);
      if (!best || better(lens, best.lens)) best = { cols, lens };
      return;
    }
    let s = toks[i].t;
    for (let e = i; e < toks.length; e++) {
      if (e > i) s += toks[e].join + toks[e].t;
      if (columnLength(s) > max) break;
      walk(e + 1, [...cols, s]);
    }
  };
  walk(0, []);
  return best?.cols ?? null;
}

const column = (s: string): CoverColumn => {
  const chars: string[] = [];
  const spaces: number[] = [];
  for (const ch of Array.from(s)) {
    if (ch === ' ') spaces.push(chars.length);
    else chars.push(ch);
  }
  return { chars, spaces };
};

export function coverLayout(title: string): CoverLayout {
  const t = clean(title);
  if (!t) return { columns: [column('?')], scale: 0.4 };
  const two = columnsOf(t, 5, 2);
  if (two) return { columns: two.map(column), scale: 0.2 };
  const three = columnsOf(t, 6, 3);
  if (three) return { columns: three.map(column), scale: 0.16 };
  return { columns: [column(Array.from(t)[0])], scale: 0.4 }; // 그래도 넘치면 첫 글자 하나를 가운데에(크기와 무관한 마지막 물러남)
}
