// PWA 설치 유도 칩 — 전역 ESM (빌드 없음, static 직접 서빙)
//
// 역할: 우하단 코너 알약 칩(+ × 닫기)을 document.body에 주입한다.
// 플랫폼 분기: 데스크톱 크로미움 → PWA 설치(beforeinstallprompt) / 그 외(모바일 포함) → 숨김.
//   모바일 칩은 미니앱으로 보내던 갈래였다 — 미니앱 철수(2027-01-09 종료)로 걷었다.
// 7일 침묵: ×로 닫으면 localStorage에 타임스탬프 저장, 7일간 표시하지 않음.

// ──────────────────────────────────────────────────────────
// 순수 함수 (export — vitest 단위 테스트 대상)
// ──────────────────────────────────────────────────────────

/** localStorage 저장 키 */
export const DISMISS_KEY = 'pwa-install-dismissed';

/** 7일(밀리초) */
export const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * 침묵이 아직 유효한지 반환한다.
 * @param {number} nowMs - 현재 시각(ms)
 * @param {number|null|undefined} storedMs - 저장된 dismissed 타임스탬프
 * @returns {boolean} true = 7일 이내(칩 숨김), false = 기간 초과 또는 미저장(칩 표시)
 */
export function isDismissalActive(nowMs, storedMs) {
    if (storedMs == null) return false;
    return (nowMs - storedMs) < DISMISS_MS;
}

/**
 * UA 문자열과 display-mode로 설치 지원 플랫폼을 판별한다.
 * @param {string} ua - navigator.userAgent
 * @param {'standalone'|'browser'|string} displayMode - 현재 display-mode
 * @returns {'standalone'|'ios'|'android'|'desktop-chromium'|'unsupported'}
 */
export function detectPlatform(ua, displayMode) {
    if (displayMode === 'standalone') return 'standalone';

    // 모바일은 브라우저를 가리지 않는다 — 모바일이면 칩을 숨기므로, 크로미움 모바일이
    // desktop-chromium으로 새지 않게 크로미움 판별보다 먼저 거른다.
    if (/iPad|iPhone|iPod/.test(ua)) return 'ios';
    if (/Android/.test(ua)) return 'android';

    // 설치 유도가 남은 곳은 데스크톱뿐이라, 크로미움 판별도 여기서만 한다.
    // Chrome/ 포함 · Opera(OPR/) 제외 — Edge는 UA에 Chrome/이 있어 여기 해당한다.
    const isChromium = /Chrome\//.test(ua) && !/OPR\//.test(ua);
    return isChromium ? 'desktop-chromium' : 'unsupported';
}

/**
 * 칩의 표시 모드를 결정한다.
 *
 * <p>데스크톱 크로미움만 설치 칩을 띄운다 — 그 바탕화면 바로가기는 남는 자산이다. 모바일(ios·android)은
 * 마지막 숨김으로 떨어진다 — 미니앱으로 보내던 갈래는 미니앱 철수로 걷었다.
 *
 * @param {string} platform - detectPlatform 반환값
 * @param {boolean} dismissed - 침묵 활성 여부
 * @returns {'hidden'|'prompt'}
 */
export function decideChip(platform, dismissed) {
    if (platform === 'standalone') return 'hidden';
    if (dismissed) return 'hidden';
    if (platform === 'desktop-chromium') return 'prompt';
    return 'hidden';
}

// ──────────────────────────────────────────────────────────
// 브라우저 전용 초기화 (node/vitest 환경 제외)
// ──────────────────────────────────────────────────────────

if (typeof window !== 'undefined') {
    _initInstallChip();
}

function _initInstallChip() {
    let deferred = null;

    const storedRaw = localStorage.getItem(DISMISS_KEY);
    const dismissed = isDismissalActive(Date.now(), storedRaw ? Number(storedRaw) : null);

    const isStandalone = window.matchMedia('(display-mode: standalone)').matches
        || window.navigator.standalone === true; // iOS Safari 독립 실행 감지
    const displayMode = isStandalone ? 'standalone' : 'browser';

    const platform = detectPlatform(navigator.userAgent, displayMode);
    const mode = decideChip(platform, dismissed);

    if (mode === 'hidden') return;

    // 크로미움('prompt'): beforeinstallprompt 이벤트를 가로채 칩 클릭 시 사용
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferred = e;
        _showChip(deferred);
    });

    // 이미 설치 완료되면 칩 제거
    window.addEventListener('appinstalled', () => {
        const chip = document.getElementById('pwa-install-chip');
        if (chip) chip.remove();
    });
}

function _showChip(deferred) {
    if (document.getElementById('pwa-install-chip')) return; // 중복 방지

    const labelText = '홈 화면에 추가';

    const chip = document.createElement('div');
    chip.id = 'pwa-install-chip';
    chip.setAttribute('role', 'group');
    chip.setAttribute('aria-label', labelText);
    chip.style.cssText = [
        'position:fixed',
        'bottom:calc(env(safe-area-inset-bottom,0px) + 72px)',
        'right:16px',
        'z-index:100',
        'display:flex',
        'align-items:center',
        'gap:6px',
        'padding:8px 10px 8px 14px',
        // 인라인 스타일은 CSS의 어떤 테마 규칙보다 세다 — 여기에 hex를 두면 다크에서 이 칩만
        // 라이트 값으로 떠 있는다(실측으로 잡힌 자리다). 그래서 전부 토큰이다.
        // 에디토리얼: 떠 있는 것 = 종이 + 잉크 1px(그림자·흐림 0). 홈의 검정 알약과 겹치지 않게 채우지 않는다.
        'background:var(--card-bg)',
        'color:var(--text)',
        'border:1px solid var(--text)',
        'border-radius:9999px',
        'font-size:13px',
        'font-weight:500',
        'user-select:none',
        'transition:opacity .2s',
        'cursor:default',
    ].join(';');

    // 메인 라벨 (클릭 가능)
    const label = document.createElement('button');
    label.type = 'button';
    label.textContent = labelText;
    label.setAttribute('aria-label', labelText);
    label.style.cssText = [
        'background:none',
        'border:none',
        'color:inherit',
        'font:inherit',
        'cursor:pointer',
        'padding:0',
        'white-space:nowrap',
    ].join(';');

    // 닫기 버튼
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '안내 닫기');
    closeBtn.textContent = '×';
    closeBtn.style.cssText = [
        'background:none',
        'border:none',
        'color:var(--muted)',
        'font-size:20px',
        'line-height:1',
        'cursor:pointer',
        'padding:0 2px',
    ].join(';');

    chip.appendChild(label);
    chip.appendChild(closeBtn);
    document.body.appendChild(chip);

    // 메인 클릭 동작
    label.addEventListener('click', () => {
        if (deferred) {
            deferred.prompt();
            deferred.userChoice.then(() => chip.remove());
        }
    });

    // 닫기 동작 — 7일 침묵
    closeBtn.addEventListener('click', () => {
        localStorage.setItem(DISMISS_KEY, String(Date.now()));
        chip.remove();
    });
}

// iOS 수동 설치 안내 오버레이(_showIosOverlay)는 걷었다 — 화면 하단을 덮는 시트라
// 웹에도 T-183의 「덮지 않는다」를 적용했다. 모바일은 칩 자체를 띄우지 않는다.
