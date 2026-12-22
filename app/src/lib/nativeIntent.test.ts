// 라우트 폴더(src/app) 안의 파일은 화면으로 잡히므로 테스트는 여기에 둔다.
import { redirectSystemPath } from '../app/+native-intent';
import { studySwitch } from './studySwitch';
import { widgetIntent } from './widgetIntent';

afterEach(() => studySwitch.set(false)); // 열림은 모듈 상태 — 다음 테스트로 새지 않게

describe('redirectSystemPath — 위젯 단추(REQ-181)', () => {
  test('REQ-181 · redirectSystemPath — 위젯 주소는 요청을 걸고 홈 경로를 낸다', () => {
    widgetIntent.take('study', 0); // 앞 칸 비우기
    expect(redirectSystemPath({ path: 'booktimer://widget/stop-study', initial: false })).toBe('/');
    const i = widgetIntent.take('study', Date.now());
    expect(i).toMatchObject({ action: 'stop', mode: 'study' });
    expect(redirectSystemPath({ path: 'booktimer-dev://widget/start', initial: true })).toBe('/');
    expect(widgetIntent.take('reading', Date.now())).toMatchObject({ action: 'start', mode: 'reading' });
  });

  test("REQ-567 · redirectSystemPath — 공부 [측정 종료]는 공부를 열고 '/' · [읽기 시작] · 독서 [측정 종료]는 닫고 '/'", () => {
    expect(redirectSystemPath({ path: 'booktimer://widget/stop-study', initial: true })).toBe('/');
    expect(studySwitch.get()).toBe(true);
    for (const path of ['booktimer://widget/start', 'booktimer://widget/stop-reading']) {
      studySwitch.set(true);
      expect(redirectSystemPath({ path, initial: false })).toBe('/');
      expect(studySwitch.get()).toBe(false);
    }
    widgetIntent.take('study', 0);
    widgetIntent.take('reading', 0);
  });
});

describe('redirectSystemPath — 앱 밖 주소는 독서 쪽으로(REQ-579)', () => {
  test("REQ-579 · redirectSystemPath — 위젯이 아닌 앱 주소(LA 'booktimer://' · 책 주소)는 공부를 닫는다 · 카카오 복귀(null)는 건드리지 않는다", () => {
    for (const path of ['booktimer://', 'booktimer-dev:///book/1']) {
      studySwitch.set(true);
      expect(redirectSystemPath({ path, initial: false })).toBe(path);
      expect(studySwitch.get()).toBe(false);
    }
    studySwitch.set(true);
    expect(redirectSystemPath({ path: 'kakaobfbfa22db12bfb12770dbac22e8215b0://oauth?code=x', initial: false })).toBeNull();
    expect(studySwitch.get()).toBe(true);
  });
});

describe('redirectSystemPath — 카카오톡 로그인 복귀', () => {
  it('카카오 복귀 주소는 라우터에 넘기지 않는다(카카오 SDK 몫 — 넘기면 Unmatched Route)', () => {
    expect(redirectSystemPath({ path: 'kakaobfbfa22db12bfb12770dbac22e8215b0://oauth?code=x', initial: false })).toBeNull();
    expect(redirectSystemPath({ path: 'kakao0fb70962dd03100ad2d0efa10c947c31://oauth?code=x', initial: true })).toBeNull();
  });

  it('앱 주소는 그대로 넘긴다 — 쿼리에 kakao가 들어 있어도', () => {
    expect(redirectSystemPath({ path: 'booktimer-dev:///book/1', initial: false })).toBe('booktimer-dev:///book/1');
    expect(redirectSystemPath({ path: 'booktimer:///search?q=kakao', initial: true })).toBe('booktimer:///search?q=kakao');
  });

  it('카카오가 아닌 등록 스킴도 그대로 넘긴다 — 허용 목록으로 바꾸면 구글 역순 스킴이 조용히 버려진다', () => {
    const google = 'com.googleusercontent.apps.20889772436-j1vun6jjup350gg3l26igcc0421tanph:/oauthredirect?code=x';
    expect(redirectSystemPath({ path: google, initial: false })).toBe(google);
  });
});
