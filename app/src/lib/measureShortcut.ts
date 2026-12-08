// Option+P 판정(REQ-105). import 0 — 테스트가 그대로 읽는다.
/** 누르고 있는 반복과 다시 누름을 가르는 간격(조절 상수 — U-99 ⑨). iPad 기본 키 반복 간격(0.1초)보다 길고, 떼었다 다시 누르는 간격보다 짧게 */
export const REPEAT_GAP_MS = 250;
/** 시작 · 정지 뒤 두 번째 누름을 버리는 간격(타이머 오프라인 REQ-372 — 조절 상수). 기기 쪽 시작 · 정지는 몇 ms라 busy가 막지 못한다.
 *  ⌥P를 누르고 있을 때 오는 첫 반복(iPad 기본 0.4초 뒤)도 이 문이 버린다 — 키 반복 지연보다 짧게 줄이지 않는다(REQ-105 테스트가 잡는다) */
export const TOGGLE_GAP_MS = 700;

/** 화면에 측정 버튼이 없거나 시트가 덮으면 꺼짐(on=false) · 요청 중이면 켠 채 무시(target=null). target은 버튼의 처리기 그 함수다. */
export function measureShortcut(p: { button: (() => unknown) | null; busy: boolean; covered: boolean }) {
  const on = p.button !== null && !p.covered;
  return { on, target: on && !p.busy ? p.button : null };
}

/** 보유자 셈 — 네이티브 켜짐 플래그는 앱에 하나다. 첫 보유자가 켜고 마지막 보유자가 놓을 때만 끈다(두 탭의 포커스 · 블러 순서와 무관). */
export function shortcutHolders(setNative: (on: boolean) => void): () => () => void {
  let count = 0;
  return () => {
    if (count++ === 0) setNative(true);
    let held = true;
    return () => {
      if (!held) return; // 두 번 놓아도 한 번
      held = false;
      if (--count === 0) setNative(false);
    };
  };
}

/**
 * 새 누름이면 참. 앞 이벤트(버린 것 포함)와 REPEAT_GAP_MS 안이면 누르고 있는 반복이라 거짓이고, 받은 누름과 gap 안이어도 거짓이다.
 * 버린 누름은 gap 창을 늘리지 않는다 — 창보다 짧은 간격의 연타가 끝없이 버려지지 않게(2026-12-07 iPad 실측). gap 0 = 반복만 거른다(⌥P 단축키 층).
 * shortcut: 시간만으로 가른다 — 키 반복 지연을 TOGGLE_GAP_MS보다, 간격을 REPEAT_GAP_MS보다 길게 바꾼 기기에선 누르고 있기가 다시 누름으로 보인다.
 *   다음 네이티브 빌드에서 UIKeyCommand.repeatBehavior = .nonRepeatable(iOS 26)로 가르면 REPEAT_GAP_MS 사슬이 필요 없다(plan.md ⏸).
 */
export function repeatGate(gap = 0): (now: number) => boolean {
  let taken = -Infinity; // 마지막으로 받은 누름
  let prev = -Infinity; // 마지막 이벤트(버린 것 포함)
  return (now) => {
    const ok = now - prev >= REPEAT_GAP_MS && (now - taken >= gap || now < taken); // now < taken = 시계가 뒤로 갔다 — 받은 시각의 창에 갇히지 않게
    prev = now;
    if (ok) taken = now;
    return ok;
  };
}
