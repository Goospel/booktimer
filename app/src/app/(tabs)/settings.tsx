// 설정(PR-I · 피그마 R7 「PR-I 설정」 확정 — S-SET · S-SET-TIME · S-SET-PERM · S-SET-AI · S-SET-LOGOUT).
// 무리 다섯 「알림 → AI 질문 → 내보내기 → 안내 → 계정」(내보내기는 1.4.0 출처 붙이기) + 그림 출처 · 빌드 줄. 검정 알약 0 · 진입 직후 덮는 것 0 — 권한 창은 스위치를 켤 때만 뜬다.
// U7 — 언어 3.8 · 시안 G-settings: 묶은 목록 판 없이 바탕 위 섹션 라벨 + 줄(줄 사이에만 hairline — RowGroup). 채움 키 0 · 빨강은 「계정 삭제」 글자에만.
import DateTimePicker from '@expo/ui/community/datetime-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import * as Updates from 'expo-updates';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, useColorScheme, View } from 'react-native';

import { account, type AccountInfo, ApiError, failText, session, writing } from '../../api/client';
import type { ConsentView } from '../../api/types';
import { TabScreen } from '../../components/TabScreen';
import { base, Button, Notice, Row, RowGroup, SectionLabel, SwitchRow, Txt, useStacked } from '../../components/ui';
import { kakaoLogout } from '../../lib/auth/kakao';
import { buildInfoLine } from '../../lib/buildInfo';
import { deleteVia } from '../../lib/deleteVia';
import { CREDIT_KEY, creditOn } from '../../lib/exportText';
import { clearAll, pendingAll } from '../../lib/draftSync';
import { dateLabel } from '../../lib/format';
import { logout } from '../../lib/logout';
import { isDirty } from '../../lib/measureLedger';
import { loadDashboard, measureStore } from '../../lib/measureSync';
import { askPermission, permission, type PermissionState, reminderStore, syncReminders } from '../../lib/notify';
import { openUrl } from '../../lib/openUrl';
import { clampTime, DEFAULT_REMINDER, type ReminderSetting } from '../../lib/reminders';
import { syncSurfacesNow } from '../../lib/surfaceSync';
import { entryVisible, loadTips, TIP_ENTRY, tipStore } from '../../lib/tip';
import { color, layout, palette, space } from '../../theme/tokens';

// 맨 아래 줄은 지금 뜬 JS가 무엇인지 기기에서 읽는 자리다(앞당김 보충 REQ-72 · U-40).
const BUILD_LINE = buildInfoLine({
  version: Constants.expoConfig?.version ?? '?',
  channel: Updates.channel,
  updateId: Updates.updateId,
  isEmbeddedLaunch: Updates.isEmbeddedLaunch,
  updatesEnabled: Updates.isEnabled,
});

/** 처리방침 11절 문의처와 같은 값 — Apple 앱 계정은 웹 로그인이 없어 웹 문의함을 못 쓴다 */
const CONTACT = 'kimsadol369785@gmail.com';
const PERM_TEXT = '알림을 허용해야 독서 알림을 받을 수 있어요 — iPhone 설정에서 Hootnote 알림을 켜 주세요';

type NoticeState = { at: 'ai' | 'info'; message: string; tone?: 'info' | 'error' } | null;

const todayAt = (h: number, m: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
};

/**
 * 알림을 오늘 대시보드로 다시 맞춘다(REQ-348 · 349). 읽기는 가게를 지나고(loadDashboard), 맞추기는 루트와 같은 한 줄이다(syncSurfacesNow — REQ-363).
 * 맞추는 순간의 시각으로 굴려 계산한다. 못 읽으면 마지막 대시보드(캐시)로 — 그것도 없으면 null(오늘 것도 건다 — 다음 읽기가 고친다).
 */
async function resyncReminders() {
  await loadDashboard().catch(() => undefined);
  await syncSurfacesNow();
}

export default function Settings() {
  const stacked = useStacked();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light'; // 시간 고르개 accentColor는 문자열만 받는다(동적 색 X)
  const [setting, setSetting] = useState<ReminderSetting>(DEFAULT_REMINDER);
  const [perm, setPerm] = useState<PermissionState | null>(null);
  const [tried, setTried] = useState(false);
  const [acc, setAcc] = useState<AccountInfo | null>(null);
  const [consent, setConsent] = useState<ConsentView | null>(null);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 권한 창이 닫히며 AppState active가 load를 부른다 — 켜기 · 시각 바꾸기보다 먼저 나간 load가 끝나며 옛 설정으로 덮지 않게 순번을 본다
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const [s, p, a] = await Promise.all([reminderStore.get(), permission().catch(() => null), session.account()]);
    if (seq === loadSeq.current) {
      setSetting(s);
      setPerm(p);
    }
    setAcc(a);
    try {
      setConsent(await account.consent());
      setConsentError(null);
    } catch (e) {
      setConsentError(failText(e, '동의 상태를 불러오지 못했어요 — 잠시 뒤 다시 해 주세요'));
    }
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void load());
    return () => sub.remove();
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  // 응원 입구는 상품을 하나라도 불러왔을 때만(REQ-02). 아직 못 불러왔으면 포커스마다 다시 묻는다
  const [tipsOn, setTipsOn] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (!tipsOn) void loadTips(tipStore).then((p) => setTipsOn(entryVisible(p)));
    }, [tipsOn]),
  );

  // 내보낼 때 출처 붙이기(1.4.0 REQ-12) — 기기 설정 · 기본 꺼짐
  const [credit, setCredit] = useState(false);
  useEffect(() => {
    void creditOn(AsyncStorage).then(setCredit);
  }, []);
  async function setCreditOn(on: boolean) {
    setCredit(on);
    await AsyncStorage.setItem(CREDIT_KEY, on ? '1' : '0');
  }

  async function toggle(next: boolean) {
    setNotice(null);
    if (!next) {
      const s = { ...setting, on: false };
      loadSeq.current++;
      await reminderStore.set(s);
      setSetting(s);
      await syncReminders(null); // 계획 0 → 우리 예약 전부 취소(목표 달성 포함 — REQ-92)
      return;
    }
    let p = await permission();
    if (p.status === 'undetermined') p = await askPermission();
    loadSeq.current++; // 권한 창 사이에 나간 load를 무효로
    setPerm(p);
    setTried(true);
    if (p.status !== 'granted') return; // 꺼진 채 — 안내는 렌더가 그린다
    const s = { ...setting, on: true };
    await reminderStore.set(s);
    setSetting(s);
    await resyncReminders();
  }

  function pick(d: Date) {
    const s = { ...setting, ...clampTime({ hour: d.getHours(), minute: d.getMinutes() }) };
    loadSeq.current++;
    setSetting(s);
    void reminderStore.set(s);
    // 휠이 돌 때마다 30개를 다시 걸지 않는다 — 1초 뒤 한 번
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void resyncReminders(), 1000);
  }

  function withdraw() {
    setNotice(null);
    Alert.alert('AI 질문 동의를 거둘까요?', '거두면 다음에 질문을 받을 때 다시 물어요. 받은 질문과 쓴 글은 그대로예요', [
      { text: '취소', style: 'cancel' },
      {
        text: '거두기',
        onPress: () => {
          writing.consent(false).then(
            (v) => {
              setConsent(v);
              setNotice({ at: 'ai', message: 'AI 질문 동의를 거뒀어요' });
            },
            (e) => {
              const early = e instanceof ApiError && e.status === 503; // 시행일 전 — 서버 문구 그대로(안내)
              setNotice({ at: 'ai', message: failText(e, '동의를 거두지 못했어요 — 잠시 뒤 다시 해 주세요'), tone: early ? 'info' : 'error' });
            },
          );
        },
      },
    ]);
  }

  async function mail() {
    setNotice(null);
    if (!(await openUrl(`mailto:${CONTACT}?subject=${encodeURIComponent('Hootnote 문의')}`))) {
      setNotice({ at: 'info', message: `메일 앱을 열지 못했어요 — ${CONTACT}로 보내 주세요` });
    }
  }

  async function onLogout() {
    setNotice(null);
    const [userId, a] = await Promise.all([session.userId(), session.account()]);
    await logout({
      // 기기 원장도 센다 — 진행 중 측정 · 보낼 측정은 서버가 모른다(타이머 오프라인 Q1 · REQ-364). 보내기는 기다리지 않는다(지하에서 무반응 10초를 피한다)
      pending: async () => (userId === null ? 0 : await pendingAll(AsyncStorage, userId)) + (isDirty(measureStore.get()?.ledger) ? 1 : 0),
      confirm: () =>
        new Promise<boolean>((ok) =>
          Alert.alert(
            '로그아웃할까요?',
            '이 기기에만 있는 저장 안 된 글이나 측정 기록이 있어요 — 로그아웃하면 지워져요',
            [
              { text: '취소', style: 'cancel', onPress: () => ok(false) },
              { text: '그래도 로그아웃', style: 'destructive', onPress: () => ok(true) },
            ],
            { cancelable: false },
          ),
        ),
      revoke: () => account.logout(),
      clearDrafts: async () => {
        await measureStore.close(); // 줄에 선 측정 칸 쓰기가 끝난 뒤에 지운다 — 지운 칸이 되살아나지 않게(REQ-364)
        if (userId !== null) await clearAll(AsyncStorage, userId);
      },
      clearSession: () => session.clear(), // 루트 세션 구독이 로그인 화면 + 기기 표면 정리
      authProvider: a.authProvider, // KAKAO면 SDK 로그아웃(REQ-112 — 최선 노력)
      kakaoLogout,
    });
  }

  const permBlocked = perm !== null && perm.status !== 'granted' && (tried || setting.on);
  const consented = consent?.aiConsent === true;
  const at = (where: 'ai' | 'info') =>
    notice?.at === where ? <Notice message={notice.message} tone={notice.tone} /> : null;

  return (
    <TabScreen title="설정">
      <View style={{ paddingHorizontal: layout.gutter }}>
        <Group
          title="알림"
          help="읽을 시간과 목표를 채운 순간을 알려 드려요"
          notice={permBlocked ? <Notice message={PERM_TEXT} action={{ label: '설정 열기', onPress: () => void Linking.openSettings() }} /> : null}
        >
          <SwitchRow label="독서 알림" value={setting.on} onChange={(v) => void toggle(v)} />
          {setting.on ? (
            <View style={[base.switchRow, stacked && stackedRow]}>
              <Txt v="row" w={400} style={stacked ? undefined : { flex: 1 }}>
                알림 시각
              </Txt>
              <DateTimePicker
                mode="time"
                display="compact"
                locale="ko_KR"
                accentColor={palette[scheme].ink}
                value={todayAt(setting.hour, setting.minute)}
                minimumDate={todayAt(8, 0)}
                maximumDate={todayAt(22, 0)}
                onValueChange={(_, d) => pick(d)}
              />
            </View>
          ) : null}
        </Group>

        <Group
          title="AI 질문"
          help={!consentError && consent && !consented ? '글쓰기에서 「질문 받기」를 누르면 물어요' : undefined}
          notice={consentError ? <Notice message={consentError} tone="error" action={{ label: '다시 불러오기', onPress: () => void load() }} /> : at('ai')}
        >
          {consentError ? null : (
            // 「동의 거두기」 = 행 꼬리 보조 키 44 — 그 줄만 위아래 8(높이 60 · 언어 3.8 · 개정 3 SE5)
            <View style={[base.switchRow, { paddingVertical: space[2] }, stacked && stackedRow]}>
              {consent === null ? (
                <Txt v="row" w={400} style={{ color: color.text2 }}>
                  불러오는 중이에요
                </Txt>
              ) : (
                <Txt v="row" w={400} style={stacked ? undefined : { flex: 1 }}>
                  {consented && consent.aiConsentAt ? `${dateLabel(new Date(consent.aiConsentAt))}에 동의했어요` : '아직 동의하지 않았어요'}
                </Txt>
              )}
              {consented ? <Button kind="outline" label="동의 거두기" onPress={withdraw} /> : null}
            </View>
          )}
        </Group>

        <Group title="내보내기">
          <SwitchRow label="내보낼 때 출처 붙이기" value={credit} onChange={(v) => void setCreditOn(v)} help="쪽지를 내보내면 글 끝에 「— Hootnote에서 씀」과 앱 주소가 붙어요" />
        </Group>

        <Group title="안내" notice={at('info')}>
          <Row title="처리방침" w={400} icon="arrow.up.right" accessibilityHint="웹 페이지를 열어요" onPress={() => void openUrl('https://booktimer.app/privacy')} />
          <Row title="이용약관" w={400} icon="arrow.up.right" accessibilityHint="웹 페이지를 열어요" onPress={() => void openUrl('https://booktimer.app/terms')} />
          <Row title="문의하기" w={400} icon="envelope" accessibilityHint="메일 앱을 열어요" onPress={() => void mail()} />
          {tipsOn ? <Row title={TIP_ENTRY} w={400} icon="chevron.right" accessibilityHint="응원 화면을 열어요" onPress={() => router.push('/tip')} /> : null}
        </Group>

        <Group
          title="계정"
          help={
            acc && (deleteVia(acc) === 'APPLE' || deleteVia(acc) === 'KAKAO') // 앱에서만 만든 계정 — 웹 계정과 잇는 길은 지운 뒤 다시 로그인뿐
              ? '웹에서 쓰던 계정이 있다면 — 이 계정을 지운 뒤 로그인 화면의 「웹에서 쓰던 계정이 있어요」로 연결할 수 있어요'
              : undefined
          }
        >
          <Row title="로그아웃" w={400} onPress={() => void onLogout()} />
          <Row title="계정 삭제" w={400} tone="danger" icon="chevron.right" accessibilityHint="계정 삭제 화면을 열어요" onPress={() => router.push('/account-delete')} />
        </Group>

        <View style={{ marginTop: space[8], gap: space[1] }}>
          <Txt v="foot" style={{ color: color.text2 }}>
            그림: Thomas Bewick, 1797(퍼블릭 도메인)
          </Txt>
          <Txt v="tick" selectable style={{ color: color.text2 }}>
            {BUILD_LINE}
          </Txt>
        </View>
      </View>
    </TabScreen>
  );
}

/** 큰 글자 — 이름 위 · 단추 아래 · 왼쪽 맞춤 */
const stackedRow = { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', paddingVertical: space[2] } as const;

/** 무리(언어 3.8) — 위 32 · 섹션 라벨 · 줄들(줄 사이에만 hairline — 라벨 아래 · 마지막 줄 아래 · 알림 띠엔 선 0) · 알림 · 도움말(각 8 위). ponytail: 셋째 화면이 쓰면 components/로 */
function Group(p: { title: string; help?: string; notice?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ marginTop: space[8] }}>
      <SectionLabel label={p.title} />
      <RowGroup>{p.children}</RowGroup>
      {p.notice ? <View style={{ marginTop: space[2] }}>{p.notice}</View> : null}
      {p.help ? (
        <Txt v="foot" style={{ marginTop: space[2], color: color.text2 }}>
          {p.help}
        </Txt>
      ) : null}
    </View>
  );
}
