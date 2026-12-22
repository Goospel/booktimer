// PiP 창(설계 2026-12-20 §5.3) — 네이티브는 그리기 · 시계 · 시스템 연결만, 판정은 app/src/lib/pip.ts · pipSync.ts.
// 바이너리에 모듈이 없으면(jest · 1.3.5 이전 바이너리) null — 쓰는 쪽(pipSync)이 아무것도 안 한다(REQ-17).
import { requireOptionalNativeModule } from 'expo';

/** 네이티브가 그리는 창 값 — 시계 = baseSeconds + max(0, floor((min(지금, capMs) − originMs) / 1000)) */
export interface NativeFrame {
  mode: 'reading' | 'study';
  title: string;
  footer: string;
  /** 오른쪽 목표 글(JS가 조립 — 비면 안 그린다) */
  goalLabel: string;
  running: boolean;
  baseSeconds: number;
  originMs: number;
  capMs: number;
  goalSeconds: number;
}

/** 실험 설정(§5.3 표) — 개발 빌드에서만 EXPO_PUBLIC_PIP로 바꾼다 */
export interface NativeOptions {
  back: boolean;
  size: number;
  alpha: number;
  mix: boolean;
  silent: boolean;
  linear: boolean;
  live: boolean;
  tb: boolean;
  prohibit: boolean;
  /** 앱이 앞에 온 뒤 우리가 창을 닫기까지 기다리는 시간(ms) — 그 전에 시스템이 먼저 닫으면 확대 단추로 본다(값은 U-642가 정한다) */
  hold: number;
}

/** at = 그 일이 네이티브에서 일어난 시각(ms) */
export type ToggleEvent = { playing: boolean; at: number };
export type RestoreEvent = { appState: 'active' | 'inactive' | 'background'; at: number };
export type StateEvent = { state: string; detail?: string; at: number };

export interface NativePip {
  /** AVPictureInPictureController.isPictureInPictureSupported() */
  isSupported(): boolean;
  /** 처음 update 전에 한 번 */
  configure(o: NativeOptions): Promise<void>;
  /** null = 닫고 끈다 */
  update(f: NativeFrame | null): Promise<void>;
  /** 말로 쓰기가 소리 세션을 놓은 직후 */
  reassertAudio(): Promise<void>;
  addListener(event: 'onToggle', listener: (e: ToggleEvent) => void): { remove(): void };
  addListener(event: 'onRestore', listener: (e: RestoreEvent) => void): { remove(): void };
  addListener(event: 'onState', listener: (e: StateEvent) => void): { remove(): void };
}

export const native = requireOptionalNativeModule<NativePip>('Pip');
