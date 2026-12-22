// 개발 빌드의 서버 요청 실패를 Metro에 한 줄로(로그·관측성 1차 PR-F · REQ-640~644).
// console 호출은 여기에만 둔다 — client.ts는 토큰 경로(REQ-174)라 계산값을 console에 못 넘긴다.
// 이 파일은 아무것도 import하지 않고 토큰 · 본문 · 서버 문구를 받지 않는다. 예외는 이름만 — 메시지엔 네이티브 문구 · 주소가 섞인다.
export type FailKind = 'timeout' | 'network' | 'auth' | 'http' | 'parse';

export interface Fail {
  kind: FailKind;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  /** 응답이 있는 갈래만(auth · http · parse) */
  response?: Pick<Response, 'status' | 'headers'>;
  cause?: unknown;
}

const WORD = /^[a-z]+(?:-[a-z]+)*$/;
const RID = /^[0-9a-f]{16}$/; // 서버 RequestIdFilter — HexFormat 16자
const NAME = /^[A-Za-z]\w{0,39}$/;

/** 경로 틀 — 쿼리 · 조각을 떼고, 소문자 낱말이 아닌 마디(숫자 ID · 인코딩된 글 등)는 {id} */
export function pathShape(path: string): string {
  return path.split(/[?#]/)[0].split('/').map((s) => (s === '' || WORD.test(s) ? s : '{id}')).join('/');
}

export function failLine({ kind, method, path, response, cause }: Fail): string {
  const rid = response?.headers.get('X-Request-Id') ?? '';
  const name = (cause as { name?: unknown } | null | undefined)?.name;
  return `[api] fail kind=${kind} ${method} ${pathShape(path)} status=${response?.status ?? '-'} rid=${RID.test(rid) ? rid : '-'} cause=${typeof name === 'string' && NAME.test(name) ? name : '-'}`;
}

export function logFail(f: Fail, dev: boolean = __DEV__): void {
  if (dev) console.log(failLine(f));
}
