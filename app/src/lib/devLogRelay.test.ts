import { ACK_MS, createRelay, installDevLogRelay, MAX_CHARS, MAX_LINES, type Sock, toText } from './devLogRelay';

// 개발 빌드 로그 중계(설계 2026-12-21-dev-log-background §6 T2 · T3) — 가짜 소켓 · 가짜 타이머로 상태 기계를 잰다.

class FakeSock implements Sock {
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data?: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {}
  send(s: string) {
    if (this.readyState !== 1) throw new Error('not open'); // RN WebSocket과 같이 OPEN 전 send는 던진다
    this.sent.push(s);
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  echo(ack: number) {
    this.onmessage?.({ data: JSON.stringify({ type: 'heartbeat', ack }) });
  }
  die() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const URL_ = 'ws://10.0.0.5:8082/hot';
type Line = { type: string; level: string; data: string[] };
const logs = (s: FakeSock): Line[] => s.sent.map((m) => JSON.parse(m) as Line).filter((m) => m.type === 'log');
const tails = (s: FakeSock) => logs(s).map((l) => l.data[l.data.length - 1]);

function setup(open?: (url: string) => Sock) {
  const socks: FakeSock[] = [];
  const relay = createRelay(URL_, {
    open:
      open ??
      ((u) => {
        const s = new FakeSock(u);
        socks.push(s);
        return s;
      }),
    setTimer: (f, ms) => setTimeout(f, ms),
    clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  });
  return { relay, socks };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('중계 REQ-02 · 줄마다 data 끝 칸에 #1부터 1씩 붙인다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['[pip] a']);
  socks[0].open();
  relay.push('warn', ['[pip] b', 'x']);
  expect(logs(socks[0])).toEqual([
    { type: 'log', level: 'log', data: ['[pip] a', '#1'] },
    { type: 'log', level: 'warn', data: ['[pip] b', 'x', '#2'] },
  ]);
});

test('중계 REQ-02 · groupEnd는 보내지 않고 group · groupCollapsed는 log 줄로 보내 번호가 이어진다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['first']);
  socks[0].open();
  socks[0].sent = [];
  relay.push('group', ['A']);
  relay.push('log', ['x']);
  relay.push('groupCollapsed', ['B']);
  relay.push('groupEnd', []);
  relay.push('log', ['y']);
  expect(logs(socks[0]).map((l) => [l.level, ...l.data])).toEqual([
    ['log', 'A', '#2'],
    ['log', 'x', '#3'],
    ['log', 'B', '#4'],
    ['log', 'y', '#5'],
  ]);
});

test('중계 REQ-03 · 열리기 전 줄은 쌓였다가 열리면 번호순으로 나간다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['a']);
  relay.push('log', ['b']);
  relay.push('log', ['c']);
  expect(socks).toHaveLength(1);
  expect(socks[0].url).toBe(URL_);
  expect(socks[0].sent).toEqual([]);
  socks[0].open();
  expect(tails(socks[0])).toEqual(['#1', '#2', '#3']);
  // 보낸 끝 번호를 heartbeat로 물어 Metro가 되돌려 주게 한다
  expect(JSON.parse(socks[0].sent[socks[0].sent.length - 1])).toEqual({ type: 'heartbeat', ack: 3 });
});

test('중계 REQ-04 · 되돌아온 번호까지 지우고 끊긴 뒤 다시 열면 확인 안 된 줄만 번호순으로 다시 보낸다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['a']); // 첫 소켓은 첫 push가 연다
  socks[0].open();
  relay.push('log', ['b']);
  relay.push('log', ['c']);
  socks[0].echo(2);
  socks[0].die();
  jest.advanceTimersByTime(ACK_MS);
  expect(socks).toHaveLength(2);
  socks[1].open();
  expect(tails(socks[1])).toEqual(['#3']);
  socks[1].echo(3);
  relay.push('log', ['d']);
  expect(tails(socks[1])).toEqual(['#3', '#4']);
});

test('중계 REQ-04 · ACK_MS 안에 확인이 없으면 소켓을 버리고 새로 열어 다시 보낸다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['a']);
  socks[0].open(); // 반쯤 열린 소켓 — send는 받지만 되돌림이 없다
  expect(tails(socks[0])).toEqual(['#1']);
  jest.advanceTimersByTime(ACK_MS - 1);
  expect(socks).toHaveLength(1);
  jest.advanceTimersByTime(1);
  expect(socks[0].closed).toBe(true);
  expect(socks).toHaveLength(2);
  socks[1].open();
  expect(tails(socks[1])).toEqual(['#1']);
  // 확인되면 더는 다시 열지 않는다
  socks[1].echo(1);
  jest.advanceTimersByTime(ACK_MS * 3);
  expect(socks).toHaveLength(2);
});

test('중계 REQ-04 · 끊긴 동안 줄이 여럿 와도 새 소켓은 ACK_MS에 하나만 연다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['a']);
  socks[0].die();
  for (const t of ['b', 'c', 'd', 'e']) relay.push('log', [t]);
  expect(socks).toHaveLength(1);
  jest.advanceTimersByTime(ACK_MS - 1);
  expect(socks).toHaveLength(1);
  jest.advanceTimersByTime(1);
  expect(socks).toHaveLength(2);
  socks[1].die(); // 다시 실패해도 다음 시도는 ACK_MS 뒤 하나
  relay.push('log', ['f']);
  expect(socks).toHaveLength(2);
  jest.advanceTimersByTime(ACK_MS);
  expect(socks).toHaveLength(3);
  socks[2].open();
  expect(tails(socks[2])).toEqual(['#1', '#2', '#3', '#4', '#5', '#6']);
});

test('중계 REQ-04 · 여는 데 ACK_MS 가까이 걸려도 열린 뒤 감시를 새로 시작한다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['a']);
  jest.advanceTimersByTime(4900);
  socks[0].open();
  jest.advanceTimersByTime(200);
  expect(socks).toHaveLength(1);
  expect(socks[0].closed).toBe(false);
  jest.advanceTimersByTime(ACK_MS - 201);
  expect(socks).toHaveLength(1);
  socks[0].echo(1);
  jest.advanceTimersByTime(ACK_MS * 2);
  expect(socks).toHaveLength(1);
});

test('중계 REQ-04 · 열리지 않는 소켓도 ACK_MS 뒤 버리고 새로 연다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['a']); // 연결이 CONNECTING에 묻힌다 — 열림도 닫힘도 오지 않는다
  jest.advanceTimersByTime(ACK_MS);
  expect(socks).toHaveLength(2);
  expect(socks[0].closed).toBe(true);
  socks[1].open();
  expect(tails(socks[1])).toEqual(['#1']);
});

test('중계 REQ-04 · 버린 소켓의 늦은 닫힘이 새 소켓을 건드리지 않는다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['a']);
  jest.advanceTimersByTime(ACK_MS); // 감시가 socks[0]을 버리고 socks[1]을 연다
  socks[0].die(); // RN은 close() 뒤에 close 이벤트를 늦게 낸다
  expect(socks[1].closed).toBe(false);
  jest.advanceTimersByTime(ACK_MS - 1);
  expect(socks).toHaveLength(2);
  socks[1].open();
  expect(tails(socks[1])).toEqual(['#1']);
});

test('중계 REQ-04 · heartbeat가 아닌 메시지는 확인으로 치지 않는다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['a']);
  socks[0].open();
  socks[0].onmessage?.({ data: JSON.stringify({ type: 'error', body: { message: 'x' } }) });
  socks[0].die();
  jest.advanceTimersByTime(ACK_MS);
  socks[1].open();
  expect(tails(socks[1])).toEqual(['#1']);
});

test('중계 REQ-05 · MAX_LINES를 넘으면 오래된 줄부터 버려 번호 틈이 생긴다', () => {
  const { relay, socks } = setup();
  for (let i = 1; i <= MAX_LINES + 5; i += 1) relay.push('log', [`l${i}`]);
  socks[0].open();
  const t = tails(socks[0]);
  expect(t).toHaveLength(MAX_LINES);
  expect(t[0]).toBe('#6');
  expect(t[t.length - 1]).toBe(`#${MAX_LINES + 5}`);
});

test('중계 REQ-06 · 문자열 · Error · 객체 · 순환 · 던지는 값 · 긴 글을 던지지 않고 글로 바꾼다', () => {
  expect(toText('[pip] a')).toBe('[pip] a');
  const e = new Error('boom');
  e.stack = 'Error: boom\n    at here (x.ts:1:1)'; // jest의 실제 스택은 MAX_CHARS를 넘어 잘린다
  expect(toText(e)).toBe(e.stack);
  const bare = new Error('bare');
  bare.stack = undefined;
  expect(toText(bare)).toBe('Error: bare');
  expect(toText({ a: 1 })).toBe('{"a":1}');
  const cyc: Record<string, unknown> = {};
  cyc.self = cyc;
  expect(toText(cyc)).toBe('[object Object]');
  const evil = {
    toJSON() {
      throw new Error('x');
    },
    toString() {
      throw new Error('y');
    },
  };
  expect(toText(evil)).toBe('[unprintable]');
  expect(toText(undefined)).toBe('undefined');
  expect(toText(null)).toBe('null');
  expect(toText(7)).toBe('7');
  const long = toText('가'.repeat(MAX_CHARS + 10));
  expect(long).toBe(`${'가'.repeat(MAX_CHARS)}…`);
  // push도 던지지 않고 번호를 이어 단다
  const { relay, socks } = setup();
  expect(() => relay.push('error', [evil, cyc, e])).not.toThrow();
  socks[0].open();
  expect(logs(socks[0])[0].data).toEqual(['[unprintable]', '[object Object]', e.stack, '#1']);
});

test('중계 REQ-06 · 소켓 open · send가 던져도 push는 던지지 않고 줄을 잃지 않는다', () => {
  const socks: FakeSock[] = [];
  let fail = true;
  const { relay } = setup((u) => {
    if (fail) throw new Error('open failed');
    const s = new FakeSock(u);
    socks.push(s);
    return s;
  });
  expect(() => relay.push('log', ['a'])).not.toThrow();
  fail = false;
  jest.advanceTimersByTime(ACK_MS);
  expect(socks).toHaveLength(1);
  // 열렸다면서 send가 던지는 소켓 — 버리고 다음 연결에서 보낸다
  socks[0].readyState = 1;
  socks[0].send = () => {
    throw new Error('send failed');
  };
  expect(() => socks[0].onopen?.()).not.toThrow();
  expect(() => relay.push('log', ['b'])).not.toThrow();
  jest.advanceTimersByTime(ACK_MS);
  expect(socks).toHaveLength(2);
  socks[1].open();
  expect(tails(socks[1])).toEqual(['#1', '#2']);
});

test('중계 REQ-07 · 글로 바꾸는 중 다시 불려도 두 줄 다 번호를 받고 번호순으로 나간다', () => {
  const { relay, socks } = setup();
  relay.push('log', ['first']);
  socks[0].open();
  socks[0].sent = [];
  const sneaky = {
    toJSON() {
      relay.push('warn', ['inner']);
      return 'outer';
    },
  };
  relay.push('log', [sneaky]);
  expect(logs(socks[0]).map((l) => l.data)).toEqual([
    ['inner', '#2'],
    ['"outer"', '#3'],
  ]);
});

// ── 설치(T3) — 가짜 internals · 가짜 appState를 주입한다 ───────────────
describe('installDevLogRelay', () => {
  const g = globalThis as { __devLogRelayOn?: boolean };
  beforeEach(() => {
    delete g.__devLogRelayOn;
  });
  afterAll(() => {
    delete g.__devLogRelayOn;
  });

  function fakes(dev: () => { url: string; bundleLoadedFromServer: boolean } = () => ({ url: 'http://10.0.0.5:8082/', bundleLoadedFromServer: true })) {
    const original = jest.fn();
    const rn = { HMRClient: { log: original as (level: string, data: readonly unknown[]) => void }, getDevServer: dev };
    let onChange: ((s: string) => void) | null = null;
    const appState = {
      addEventListener: (_t: 'change', fn: (s: string) => void) => {
        onChange = fn;
      },
    };
    const socks: FakeSock[] = [];
    const open = (u: string) => {
      const s = new FakeSock(u);
      socks.push(s);
      return s;
    };
    return { rn, original, appState, socks, open, change: (s: string) => onChange?.(s) };
  }

  test('중계 REQ-01 · 설치 뒤 HMRClient.log로 온 줄이 ws://10.0.0.5:8082/hot 소켓으로 나가고 원래 함수는 안 불린다', () => {
    const f = fakes();
    expect(installDevLogRelay(f.rn, f.appState, f.open)).toBe(true);
    f.rn.HMRClient.log('log', ['[pip] toggle stop ok']);
    expect(f.socks).toHaveLength(1);
    expect(f.socks[0].url).toBe('ws://10.0.0.5:8082/hot');
    f.socks[0].open();
    expect(logs(f.socks[0])).toEqual([{ type: 'log', level: 'log', data: ['[pip] toggle stop ok', '#1'] }]);
    expect(f.original).not.toHaveBeenCalled();
  });

  test('중계 REQ-08 · 앱이 앞으로 오면 [devlog] active 한 줄', () => {
    const f = fakes();
    installDevLogRelay(f.rn, f.appState, f.open);
    f.change('background');
    f.change('inactive');
    expect(f.socks).toHaveLength(0);
    f.change('active');
    f.socks[0].open();
    expect(logs(f.socks[0]).map((l) => l.data)).toEqual([['[devlog] active', '#1']]);
  });

  test('중계 REQ-09 · Metro에서 실린 번들에서만 · 한 번만 설치한다', () => {
    const embedded = fakes(() => ({ url: 'http://localhost:8081/', bundleLoadedFromServer: false }));
    expect(installDevLogRelay(embedded.rn, embedded.appState, embedded.open)).toBe(false);
    embedded.rn.HMRClient.log('log', ['x']);
    expect(embedded.original).toHaveBeenCalledTimes(1); // 갈아 끼우지 않았다
    expect(embedded.socks).toHaveLength(0);

    const throwing = fakes(() => {
      throw new Error('no dev server');
    });
    expect(installDevLogRelay(throwing.rn, throwing.appState, throwing.open)).toBe(false);

    const first = fakes();
    expect(installDevLogRelay(first.rn, first.appState, first.open)).toBe(true);
    const second = fakes();
    expect(installDevLogRelay(second.rn, second.appState, second.open)).toBe(false);
    second.rn.HMRClient.log('log', ['y']);
    expect(second.original).toHaveBeenCalledTimes(1);
  });
});
