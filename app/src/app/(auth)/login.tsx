// 로그인 첫 화면(시각 보충 §1.6 ② · 문구 §8 (가) · PR-P 피그마 S-LOGIN-3 안A) — 만 14세 스위치 + Apple · Google · 카카오 + 「웹에서 쓰던 계정이 있어요」.
// 웹 계정 모드만 다음 화면(연결 코드 칸)이 있고 Apple만 보인다(REQ-86 — loginProviders). 나이 스위치는 웹 가입 때 확인해 그 화면엔 없다.
// U7 — 언어 3.9 · 시안 G-login: 브랜드 묶음(각인 판 88 · 「책생글」 · 소개 줄)은 위, 행동 묶음(만 14세 ~ 웹 계정 도움말)은 아래에 붙인다(flex 최소 24 ·
// 모자라면 스크롤). 알림은 행동 묶음 안 Apple 위에 열려 사이 간격을 줄이며 위 묶음을 올린다(누른 버튼이 손가락 밑에서 사라지지 않게 — LO1). 채움 키 0.
import * as AppleAuthentication from 'expo-apple-authentication';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Image, type ImageSourcePropType, Pressable, Text, useColorScheme, View } from 'react-native';

import { appleSignIn, idTokenSignIn } from '../../api/client';
import { Button, Field, Notice, Screen, SwitchRow, Txt } from '../../components/ui';
import { appleCredential } from '../../lib/auth/apple';
import { googleSignIn } from '../../lib/auth/google';
import { kakaoIdToken } from '../../lib/auth/kakao';
import { type LoginMode, LINK_CODE_LENGTH, loginProviders, type Provider, runLogin } from '../../lib/loginGate';
import { guardOpen, isResumeFromBackground, type LoginTrack, RESUME_RELEASE_MS, shouldRelease } from '../../lib/loginResume';
import { signedOutNotice } from '../../lib/logout';
import { openUrl } from '../../lib/openUrl';
import { brand } from '../../theme/brand';
import { shadow } from '../../theme/surfaces';
import { color, font, layout, radius, space } from '../../theme/tokens';

const BUTTON_HEIGHT = 48;

// 구글 · 카카오 공식 자산(피그마가 내보낸 PNG — 다시 그리지 않는다). 표식 크기 · 표식 뒤 사이는 피그마 사양 §15 그대로
const MARK: Record<'google' | 'kakao', { src: ImageSourcePropType; size: number; gap: number; label: string }> = {
  google: { src: require('../../../assets/brand/google-g.png'), size: 20, gap: 12, label: 'Google 계정으로 로그인' },
  kakao: { src: require('../../../assets/brand/kakao-symbol.png'), size: 14, gap: 8, label: '카카오 로그인' },
};

/** 구글 · 카카오 단추 — 높이 48 · 모서리 12 · 좌우 16 · 시스템 Medium 16(큰 글자 고정 — 공식 단추 비율) · 표식+글자 묶음 가운데. */
function BrandButton(p: { kind: 'google' | 'kakao'; busy: boolean; dark: boolean; onPress: () => void }) {
  const m = MARK[p.kind];
  const c = p.kind === 'google' && p.dark ? brand.googleDark : brand[p.kind]; // 카카오는 두 테마 같음
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={m.label}
      accessibilityState={{ disabled: p.busy, busy: p.busy }}
      onPress={p.busy ? undefined : p.onPress}
      style={({ pressed }) => ({
        height: BUTTON_HEIGHT,
        borderRadius: brand.radius,
        backgroundColor: c.fill,
        borderWidth: c.stroke ? 1 : 0,
        borderColor: c.stroke ?? undefined,
        paddingHorizontal: space[4],
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: m.gap,
        opacity: p.busy ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <Image source={m.src} style={{ width: m.size, height: m.size }} />
      <Text maxFontSizeMultiplier={1} numberOfLines={1} style={[brand.label, { color: c.text }]}>
        {m.label}
      </Text>
    </Pressable>
  );
}

/** 구글이 같은 이메일의 인증 안 된 웹 계정을 알릴 때(REQ-79 — 피그마 S-LOGIN-UNVERIFIED). 「새로 시작하기」만 참. */
const confirmUnverified = () =>
  new Promise<boolean>((ok) =>
    Alert.alert(
      '새로 시작할까요?',
      '이 이메일로 만든, 인증을 마치지 않은 웹 계정이 있어요. 새로 시작하면 그 계정과 기록이 지워져요. 웹에서 이메일 인증을 마치면 그 계정으로 들어올 수 있어요',
      [
        { text: '취소', style: 'cancel', onPress: () => ok(false) },
        { text: '새로 시작하기', style: 'destructive', onPress: () => ok(true) },
      ],
      { cancelable: false },
    ),
  );

export default function Login() {
  const [mode, setMode] = useState<LoginMode>('start');
  const [ageOn, setAgeOn] = useState(false);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);
  const [busy, setBusy] = useState(false);
  const dark = useColorScheme() === 'dark';
  // U-98 ⑤ — 카카오톡에서 그냥 돌아오면 SDK 약속이 끝나지 않는다. 시도 번호로 옛 결과를 버리고, 앱 복귀 2초 뒤 같은 시도가 아직 창을 기다리며 busy면 푼다
  const track = useRef<LoginTrack>({ attempt: 0, opening: 0, busy: false }).current;
  const markBusy = (v: boolean) => {
    track.busy = v;
    setBusy(v);
  };

  // 탈퇴 뒤 한 번만 「계정을 지웠어요 …」(PR-I · REQ-111 · 112). 효과에 둔다 — 개발 모드의 두 번 부름에서 둘째(빈 값)는 덮지 않는다
  useEffect(() => {
    const m = signedOutNotice.take();
    if (m) setNotice({ message: m, tone: 'info' });
  }, []);

  useEffect(() => {
    let prev = AppState.currentState;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sub = AppState.addEventListener('change', (next) => {
      if (isResumeFromBackground(prev, next)) {
        const attempt = track.attempt;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (shouldRelease(track, attempt)) markBusy(false);
        }, RESUME_RELEASE_MS);
      }
      prev = next;
    });
    return () => {
      sub.remove();
      clearTimeout(timer);
    };
  }, []);

  async function onLogin(provider: Provider) {
    const attempt = ++track.attempt;
    const isLatest = () => track.attempt === attempt;
    setNotice(null);
    markBusy(true);
    const r = await runLogin(
      { provider, mode, ageOn, code },
      {
        // 새 시도가 시작됐으면 늦게 온 토큰은 서버로 보내지 않는다(닫음 처리) — guardOpen
        open: guardOpen(track, attempt, async (pv: Provider) =>
          pv === 'apple'
            ? ((await appleCredential())?.identityToken ?? null)
            : pv === 'google'
              ? ((await googleSignIn())?.identityToken ?? null)
              : await kakaoIdToken(),
        ),
        submit: (pv, token) =>
          pv === 'apple'
            ? appleSignIn({ mode, identityToken: token, code })
            : idTokenSignIn({ provider: pv, identityToken: token, ageConfirmed: mode === 'start' && ageOn, confirmUnverified }),
      },
    );
    if (!isLatest()) return; // 옛 시도의 늦은 결과 — busy · 알림 · 확인 창은 새 시도의 몫
    markBusy(false);
    if ('gate' in r) {
      setNotice({ message: r.gate === 'needAge' ? '만 14세 이상인지 먼저 확인해 주세요' : '연결 코드 8자리를 먼저 넣어 주세요', tone: 'error' });
    } else if ('error' in r) setNotice({ message: r.error, tone: 'error' });
    else if ('done' in r && r.notice) Alert.alert('', r.notice); // 화면 틀이 탭으로 바뀌어도 남는 시스템 확인 창
  }

  function switchMode(next: LoginMode) {
    setMode(next);
    setNotice(null);
  }

  return (
    <Screen scroll grow>
      <View style={{ flex: 1, marginTop: space[2] }}>
        {mode === 'start' ? (
          <>
            <View>
              <Plate dark={dark} />
              <Txt v="display" style={{ marginTop: space[4] }}>
                책생글
              </Txt>
              <Txt v="body" style={{ marginTop: space[2], color: color.text2 }}>
                책에서 건진 문장으로 AI가 묻고, 내가 써요
              </Txt>
            </View>
            <View style={{ flexGrow: 1, minHeight: space[6] }} />
            <SwitchRow
              label="만 14세 이상이에요"
              value={ageOn}
              onChange={(v) => {
                setAgeOn(v);
                // 오류 알림만 걷는다 — 탈퇴 뒤 안내(「… 연결은 …에서 끊어 주세요」)는 한 번만 꺼내므로 지우면 다시 볼 길이 없다
                if (v) setNotice((n) => (n?.tone === 'error' ? null : n));
              }}
              help="책생글은 만 14세 이상만 쓸 수 있어요"
            />
          </>
        ) : (
          <View>
            <Txt v="display">웹 계정 잇기</Txt>
            <Txt v="body" style={{ marginTop: space[2], color: color.text2 }}>
              웹(booktimer.app)에서 쓰던 책과 여백을 이 앱에서 이어서 쓸 수 있어요
            </Txt>
            <View style={{ marginTop: space[6] }}>
              <Field
                label="연결 코드"
                placeholder="8자리"
                value={code}
                onChangeText={setCode}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={LINK_CODE_LENGTH + 2}
                style={{ fontFamily: font.mono500 }}
              />
            </View>
            <Txt v="foot" style={{ marginTop: space[2], color: color.text2 }}>
              웹 booktimer.app에 로그인한 뒤 설정 {'>'} 앱 연결에서 받은 코드예요. 5분 동안 한 번만 쓸 수 있어요
            </Txt>
          </View>
        )}

        {notice ? (
          <View style={{ marginTop: space[6] }}>
            <Notice message={notice.message} tone={notice.tone} />
          </View>
        ) : null}

        <View style={{ marginTop: space[6], gap: space[3] }}>
          {loginProviders(mode).map((pv) =>
            pv === 'apple' ? (
              <AppleAuthentication.AppleAuthenticationButton
                // 단추 모양(검정 · 흰)은 만들 때 정해진다 — 다크 전환에 새로 만든다(언어 3.9 LO9 · 다크 값은 U-246)
                key={`${pv}-${dark ? 'white' : 'black'}`}
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                buttonStyle={dark ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                cornerRadius={brand.radius}
                style={{ height: BUTTON_HEIGHT, opacity: busy ? 0.5 : 1 }}
                onPress={busy ? () => {} : () => void onLogin('apple')}
              />
            ) : (
              <BrandButton key={pv} kind={pv} busy={busy} dark={dark} onPress={() => void onLogin(pv)} />
            ),
          )}
        </View>
        {mode === 'start' ? (
          <View style={{ marginTop: space[6], gap: space[1] }}>
            <Button kind="outline" full label="웹에서 쓰던 계정이 있어요" onPress={() => switchMode('link')} />
            <Txt v="foot" style={{ color: color.text2 }}>
              {/* 「위」와 「Google」 사이는 NBSP — 「위」가 앞 줄 끝에 매달리지 않게(언어 3.9 LO10 · 글은 같다) */}
              {'웹에서 구글로 가입했거나 구글 계정의 이메일로 가입했다면 위\u00A0Google 버튼으로 바로 들어와요'}
            </Txt>
          </View>
        ) : (
          <>
            <View style={{ marginTop: space[3] }}>
              <Button kind="text" label="처음이라면 돌아가기" onPress={() => switchMode('start')} />
            </View>
            <View style={{ flexGrow: 1 }} />
          </>
        )}

        <View style={{ marginTop: space[6], flexDirection: 'row', justifyContent: 'center', gap: space[2] }}>
          <LegalLink label="처리방침" url="https://booktimer.app/privacy" />
          <LegalLink label="이용약관" url="https://booktimer.app/terms" />
        </View>
      </View>
    </Screen>
  );
}

/** 올빼미 각인 판 88(언어 1.7-25) — 정사각 · r12 · 그림자 1(이 화면에서 유일하게 떠 있는 것). 판 = ink · 실루엣 = 라이트 bg2 / 다크 bg */
function Plate(p: { dark: boolean }) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ width: 88, height: 88, borderRadius: radius.l, backgroundColor: color.ink, boxShadow: shadow(p.dark ? 'dark' : 'light', 'housing') }}
    >
      <Image source={require('../../../assets/splash-owl.png')} style={{ width: 88, height: 88, tintColor: p.dark ? color.bg : color.bg2 }} resizeMode="contain" />
    </View>
  );
}

/** 이동 링크(언어 3.9-9) — text2 · 갈매기 없음 · 높이 44. 열지 못하면 조용히 넘어간다(openUrl) */
function LegalLink(p: { label: string; url: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={p.label}
      onPress={() => void openUrl(p.url)}
      style={({ pressed }) => ({ minHeight: layout.hit, minWidth: layout.hit, paddingHorizontal: space[2], justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
    >
      <Txt v="aux" style={{ color: color.text2 }}>
        {p.label}
      </Txt>
    </Pressable>
  );
}
