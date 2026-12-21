// 개발 빌드 전용(devLogBoot가 __DEV__ 안에서만 싣는다) — 설계 2026-12-21-dev-log-background.
// RN 자체 로그 소켓은 백그라운드를 다녀오면 닫힌 채 다시 붙지 않고 줄을 조용히 버린다(metro-runtime HMRClient — 재연결 없음).
// 그래서 console 줄을 Metro /hot에 따로 연 소켓으로 보낸다 — 줄마다 실림 안 번호 #n · Metro가 heartbeat 원문을 되돌려 주는 것으로 받았음을 확인.
// 여기서는 console을 부르지 않는다(자기 줄을 다시 싣는 고리).

export const MAX_LINES = 1000; // 넘치면 오래된 줄부터 버린다 — 번호 틈으로 드러난다
export const MAX_CHARS = 2000; // 한 칸 글 길이 상한
export const ACK_MS = 5000; // 확인 안 된 줄이 있는 동안 이 안에 진전이 없으면 소켓을 버리고 새로 연다

export type Sock = {
  readyState: number;
  send(s: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data?: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
};
export type RelayDeps = { open(url: string): Sock; setTimer(fn: () => void, ms: number): unknown; clearTimer(t: unknown): void };

/** 한 칸을 글로 — pretty-format은 쓰지 않는다(진단 줄은 전부 문자열). 무엇이 와도 던지지 않는다 */
export function toText(v: unknown): string {
  let s: string;
  try {
    if (typeof v === 'string') s = v;
    else if (v instanceof Error) s = v.stack ?? `${v.name}: ${v.message}`;
    else if (v !== null && typeof v === 'object') {
      try {
        s = JSON.stringify(v) ?? String(v);
      } catch {
        s = String(v); // 순환 참조
      }
    } else s = String(v);
  } catch {
    s = '[unprintable]';
  }
  return s.length > MAX_CHARS ? `${s.slice(0, MAX_CHARS)}…` : s;
}

export function createRelay(url: string, d: RelayDeps) {
  let seq = 0;
  let sent = 0; // 지금 소켓으로 보낸 마지막 번호 — 새 소켓이면 0으로 되감는다
  let queue: { seq: number; msg: string }[] = []; // 확인 안 된 줄, 번호순
  let sock: Sock | null = null;
  let timer: unknown = null; // 하나뿐

  const arm = () => {
    if (queue.length && timer === null) timer = d.setTimer(stall, ACK_MS);
  };
  const disarm = () => {
    if (timer !== null) {
      d.clearTimer(timer);
      timer = null;
    }
  };
  function drop() {
    const s = sock;
    sock = null;
    sent = 0;
    if (s) {
      s.onopen = s.onmessage = s.onclose = s.onerror = null; // 낡은 소켓의 늦은 이벤트를 떼어 낸다
      try {
        s.close();
      } catch {}
    }
  }
  function stall() {
    timer = null;
    drop();
    connect();
  }
  function connect() {
    let s: Sock;
    try {
      s = d.open(url);
    } catch {
      arm();
      return;
    }
    sock = s;
    sent = 0;
    s.onopen = () => {
      if (sock === s) {
        disarm(); // 열림도 진전 — 감시를 새로
        flush();
      }
    };
    s.onmessage = (e) => {
      if (sock === s) onEcho(e.data);
    };
    s.onclose = s.onerror = () => {
      if (sock === s) {
        drop();
        arm();
      }
    };
    arm();
  }
  function flush() {
    if (!sock) {
      if (timer === null) connect(); // 끊긴 동안은 타이머에 맡긴다 — 줄마다 새로 열지 않는다
      return;
    }
    if (sock.readyState !== 1) return; // 여는 중 — onopen이 부른다
    const out = queue.filter((l) => l.seq > sent);
    if (!out.length) return;
    try {
      for (const l of out) sock.send(l.msg);
      sent = out[out.length - 1].seq;
      sock.send(JSON.stringify({ type: 'heartbeat', ack: sent })); // Metro가 원문 그대로 되돌린다(HmrServer)
    } catch {
      drop();
    }
    arm();
  }
  function onEcho(raw: unknown) {
    let ack: unknown;
    try {
      const m = JSON.parse(String(raw));
      ack = m?.type === 'heartbeat' ? m.ack : undefined;
    } catch {
      return;
    }
    if (typeof ack !== 'number') return;
    const n = ack;
    queue = queue.filter((l) => l.seq > n);
    disarm();
    flush();
    arm();
  }
  return {
    push(level: string, data: readonly unknown[]) {
      if (level === 'groupEnd') return; // Expo reporter가 안 찍는다 — 번호를 쓰면 가짜 틈
      if (level === 'group' || level === 'groupCollapsed') level = 'log'; // 짝(groupEnd)을 안 보내니 들여쓰기 · 접기 없이 평범한 줄로
      try {
        const parts = data.map(toText); // 여기서 다시 불려도(재진입) 아직 번호를 안 매겼다 — 순서가 안 꼬인다
        seq += 1;
        queue.push({ seq, msg: JSON.stringify({ type: 'log', level, data: [...parts, `#${seq}`] }) });
        if (queue.length > MAX_LINES) queue.splice(0, queue.length - MAX_LINES);
        flush();
      } catch {} // 던지면 console 원래 함수(LogBox · 기기 로그)까지 막힌다
    },
  };
}
