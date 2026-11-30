// 책 화면 도착 숫자 굴림(언어 3.5 줌 · 시안 G-shelf readSlots) — 숫자 자리는 0~9 + 끝 0(11칸) 기둥, 0은 한 바퀴 돌아 끝 칸(10)에 선다.

export type RollSlot = { digit: true; to: number } | { digit: false; text: string };

export function arrivalSlots(label: string): RollSlot[] {
  return (label.match(/\d|\D+/g) ?? []).map((t) => (/^\d$/.test(t) ? { digit: true, to: Number(t) || 10 } : { digit: false, text: t }));
}
