// 계정 삭제(PR-I · 결정 A ① 쌓는 화면 — 피그마 S-SET-DELETE · S-SET-DELETE-WEB · PR-P S-SET-DELETE-GOOGLE · -GOOGLE-EMAIL · -KAKAO).
// 확인 셋 = 이 화면 + 그 제공자 창(구글 · 카카오는 다시 로그인 — D4 (가)) + 최종 확인 창(T-276). 뒤로 · 창 닫기 · [취소]가 취소다.
// 토큰은 저장하지 않는다 — 최종 확인 창 뒤에 바로 보낸다(서버 발급 10분 검사). 웹 갈래에선 아무것도 지우지 않는다.
// U7 — 시안 없음 · 부품 규칙(REQ-478): 큰 제목 · 안내(첫 줄 본문 ink · 나머지 보조 text2) · 채움 키 하나(두 갈래는 배타) · 확인 창 셋은 시스템. 문구 0 변경.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';

import { account, session } from '../api/client';
import { Button, Notice, Screen, Txt } from '../components/ui';
import { appleCredential } from '../lib/auth/apple';
import { googleSignIn, revokeGoogle } from '../lib/auth/google';
import { kakaoIdToken, kakaoUnlink } from '../lib/auth/kakao';
import { APPLE_AGAIN_LINE, confirmFor, deleteAccount, deleteCopy, deleteVia, type Via, WEB_DELETE_URL } from '../lib/deleteVia';
import { clearAll, pendingAll } from '../lib/draftSync';
import { signedOutNotice } from '../lib/logout';
import { measureStore } from '../lib/measureSync';
import { openUrl } from '../lib/openUrl';
import { color, space } from '../theme/tokens';

const openWeb = () => void openUrl(WEB_DELETE_URL); // 열지 못하면 조용히 — 안내 글이 웹에서 지우는 길을 이미 말한다

type Info = { via: Via; authProvider: string | null; appleLinked: boolean; pending: number; userId: number | null };

export default function AccountDelete() {
  const [info, setInfo] = useState<Info | null>(null);
  const [notice, setNotice] = useState<{ message: string; web?: true } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [acc, userId] = await Promise.all([session.account(), session.userId()]);
      const pending = userId === null ? 0 : await pendingAll(AsyncStorage, userId);
      setInfo({ via: deleteVia(acc), authProvider: acc.authProvider, appleLinked: acc.appleLinked, pending, userId });
    })().catch(() => setInfo({ via: 'WEB', authProvider: null, appleLinked: false, pending: 0, userId: null })); // 못 읽으면 아무것도 지우지 않는 웹 갈래
  }, []);

  async function onDelete(i: Info) {
    if (i.via === 'WEB') return;
    setNotice(null);
    setBusy(true);
    try {
      const r = await deleteAccount(
        { via: i.via, appleLinked: i.appleLinked },
        {
          confirm: confirmFor(i.via, { apple: appleCredential, google: googleSignIn, kakao: kakaoIdToken }),
          alert: Alert.alert, // 최종 확인 창 — 안에서 this를 쓰지 않아 그대로 넘긴다(RN `Libraries/Alert/Alert.js:94-101`)
          apple: appleCredential,
          remove: account.remove,
          unlinkKakao: kakaoUnlink,
          revokeGoogle,
          clearDrafts: async () => {
            await measureStore.close(); // 줄에 선 측정 칸 쓰기가 끝난 뒤에 지운다(REQ-364)
            if (i.userId !== null) await clearAll(AsyncStorage, i.userId);
          },
          // 표지는 세션을 지우기 전에 — 지우는 순간 루트 틀이 로그인 화면을 그린다
          clearSession: async (message) => {
            signedOutNotice.set(message);
            await session.clear();
          },
        },
      );
      if ('error' in r) setNotice({ message: r.error, web: r.web });
    } finally {
      setBusy(false); // 세션 지우기가 실패해도 단추가 busy로 굳지 않게
    }
  }

  const copy = info && deleteCopy({ via: info.via, authProvider: info.authProvider });

  return (
    <Screen stacked scroll>
      <Txt v="display">계정 삭제</Txt>
      {info === null ? (
        <View style={{ flexDirection: 'row', gap: space[2], alignItems: 'center' }}>
          <ActivityIndicator color={color.text2} />
          <Txt v="aux" style={{ color: color.text2 }}>
            불러오는 중이에요
          </Txt>
        </View>
      ) : copy ? (
        <>
          <View style={{ gap: space[2] }}>
            <Txt v="body">계정을 지우면 이 계정의 책·여백·글과 독서·공부 기록이 모두 지워지고 되돌릴 수 없어요</Txt>
            <Txt v="aux" style={{ color: color.text2 }}>
              {copy.line}
            </Txt>
            {info.via !== 'APPLE' && info.appleLinked ? (
              <Txt v="aux" style={{ color: color.text2 }}>
                {APPLE_AGAIN_LINE}
              </Txt>
            ) : null}
            {info.pending > 0 ? (
              <Txt v="aux" style={{ color: color.text2 }}>
                이 기기에만 있는 저장 안 된 글 {info.pending}편도 함께 지워져요
              </Txt>
            ) : null}
          </View>
          {notice ? (
            <Notice message={notice.message} tone="error" action={notice.web ? { label: '웹 설정 열기', onPress: openWeb } : undefined} />
          ) : null}
          <View style={{ marginTop: space[2] }}>
            <Button kind="ink" label={copy.button} busy={busy} onPress={() => void onDelete(info)} />
          </View>
        </>
      ) : (
        <>
          <View style={{ gap: space[2] }}>
            <Txt v="body">웹(booktimer.app)에서 만든 계정이라 웹 설정에서 지울 수 있어요</Txt>
            <Txt v="aux" style={{ color: color.text2 }}>
              지우면 웹·토스 미니앱 기록까지 모두 지워져요
            </Txt>
            <Txt v="aux" style={{ color: color.text2 }}>
              웹에 로그인한 뒤 설정 맨 아래 「회원 탈퇴」에서 지울 수 있어요
            </Txt>
          </View>
          <View style={{ marginTop: space[2] }}>
            <Button kind="ink" label="웹 설정 열기" onPress={openWeb} />
          </View>
        </>
      )}
    </Screen>
  );
}
