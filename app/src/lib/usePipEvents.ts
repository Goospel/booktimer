// PiP 창 사건을 판정 함수에 잇는다(설계 2026-12-20 §5.4). 판정 없음 — 연결과 개발 로그만(판정은 pip.ts · pipSync.ts — 시험).
// 백그라운드라 햅틱 · 안내 띠는 없다 — 실패 · 버림은 창이 참값(여전히 흐름)을 보이는 것으로 드러난다.
import { useEffect } from 'react';

import { native } from '../../modules/pip';
import { handlePipToggle, notePipState } from './pipSync';
import { syncSurfacesNow } from './surfaceSync';

const devLog = (s: string) => {
  if (__DEV__) console.log(s);
};
const toggle = (e: Parameters<typeof handlePipToggle>[0]) => void handlePipToggle(e, { sync: syncSurfacesNow }).then((r) => devLog(`[pip] toggle ${r}`));

/** 루트 한 곳에서 부른다 */
export function usePipEvents(): void {
  useEffect(() => {
    if (!native) return;
    const subs = [
      native.addListener('onToggle', toggle),
      native.addListener('onState', (e) => {
        notePipState(e);
        devLog(`[pip] state ${e.state}${e.detail ? ` ${e.detail}` : ''} @${new Date(e.at).toISOString().slice(11, 23)}`);
        if (e.state === 'call-began') toggle({ playing: false, at: e.at, call: true }); // 전화 = 누르지 않은 ‖(REQ-25)
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, []);
}
