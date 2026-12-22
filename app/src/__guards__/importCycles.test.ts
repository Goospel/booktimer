import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';

// 상대 import 순환 0 — Metro는 개발 앱에서 순환마다 「Require cycle」 WARN을 내고, 순환 안의 맨 위 값은 진입 순서에 따라 undefined다
// (여백 채팅 PR-2 리뷰 — chat → aiStep → marginSave → chat). 타입만 가져오는 import(`import type`)는 Babel이 지우니 세지 않는다.

const APP_SRC = resolve(__dirname, '..');
const EXTS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];
const IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^;'"]*?\sfrom\s+)?['"](\.{1,2}\/[^'"]+)['"]/gm;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === 'node_modules' ? [] : sources(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

function edges(file: string, src: string): string[] {
  return [...src.matchAll(IMPORT)].flatMap((m) => {
    const base = resolve(dirname(file), m[1]);
    const hit = EXTS.map((e) => base + e).find((p) => existsSync(p));
    return hit ? [hit] : [];
  });
}

/** 순환 하나마다 가장 작은 경로 하나(DFS 뒷간선). */
function cycles(graph: Map<string, string[]>): string[][] {
  const found: string[][] = [];
  const state = new Map<string, 'open' | 'done'>();
  const stack: string[] = [];
  const visit = (n: string) => {
    state.set(n, 'open');
    stack.push(n);
    for (const m of graph.get(n) ?? []) {
      if (state.get(m) === 'open') found.push([...stack.slice(stack.indexOf(m)), m]);
      else if (!state.has(m)) visit(m);
    }
    stack.pop();
    state.set(n, 'done');
  };
  [...graph.keys()].sort().forEach((n) => state.has(n) || visit(n));
  return found;
}

describe('상대 import 순환', () => {
  it('검사기가 심은 순환을 잡는다(양성 대조)', () => {
    const g = new Map([
      ['a', ['b']],
      ['b', ['c']],
      ['c', ['a']],
      ['d', ['a']],
    ]);
    expect(cycles(g)).toEqual([['a', 'b', 'c', 'a']]);
    expect(edges(join(APP_SRC, 'lib', 'x.ts'), "import { y } from './chat';\nimport type { T } from './marginSave';\nexport { z } from './format';")).toEqual([
      join(APP_SRC, 'lib', 'chat.ts'),
      join(APP_SRC, 'lib', 'format.ts'),
    ]);
  });

  it('app/src의 비시험 소스에 순환이 없다', () => {
    const files = sources(APP_SRC);
    const graph = new Map(files.map((f) => [f, edges(f, readFileSync(f, 'utf8'))]));
    expect(cycles(graph).map((c) => c.map((f) => relative(APP_SRC, f).replace(/\\/g, '/')).join(' → '))).toEqual([]);
  });
});
