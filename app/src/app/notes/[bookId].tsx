// 공부 필기 화면(설계 2026-12-21 §5.7) — 웹 필기와 같은 장을 앱에서 이어 쓴다. 순서(열기 · 편집 · 저장 · 장 바꾸기 · 충돌 · 들은 말)는
// 제어기 lib/noteScreen이 쥐고, 이 파일은 그리기와 묶기만 한다(forbidden WIRES가 묶기 셋을 잠근다).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Keyboard, KeyboardAvoidingView, Linking, Pressable, useColorScheme, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { session, study, studyNotes } from '../../api/client';
import type { StudyNoteView } from '../../api/types';
import { Sheet } from '../../components/Sheet';
import { Button, Notice, readColumn, Row, RowGroup, Screen, Swap, Txt, useStacked } from '../../components/ui';
import { FAILURE_NOTICE, speechHints } from '../../lib/dictation';
import { SWAP } from '../../lib/motion';
import { noteScreen, type NoteUi } from '../../lib/noteScreen';
import { studyNoteRoute } from '../../lib/studyNoteRoute';
import { CONFLICT_BODY, CONFLICT_TITLE, PHOTO_LOCKED, PHOTO_PASTE, studyNoteSync } from '../../lib/studyNoteSync';
import { useDictation } from '../../lib/useDictation';
import NoteEditor, { type NoteEditorHandle } from '../../studyNotes/NoteEditor';
import { noteDateLabel, noteLabel } from '../../studyNotes/web/notes';
import { color, layout, palette, space } from '../../theme/tokens';

const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));

export default function StudyNote() {
  const params = useLocalSearchParams<{ bookId: string; note?: string }>();
  const [route] = useState(() => studyNoteRoute(params)); // 장을 바꿔도 주소를 다시 읽지 않는다
  const [userId, setUserId] = useState<number | null>(null);
  useEffect(() => {
    void session.userId().then((id) => setUserId(id ?? 0));
  }, []);
  if (route.bookId === null) {
    return (
      <Screen stacked>
        <Stack.Screen options={{ title: '' }} />
        <Notice tone="error" message="필기를 열 수 없어요" action={{ label: '돌아가기', onPress: () => router.back() }} />
      </Screen>
    );
  }
  // 기기 칸은 사용자마다 — 사용자를 안 뒤에 제어기를 한 번 만든다
  return userId === null ? <Stack.Screen options={{ title: '' }} /> : <NoteBody bookId={route.bookId} noteId={route.noteId} userId={userId} />;
}

function NoteBody({ bookId, noteId, userId }: { bookId: number; noteId: number | null; userId: number }) {
  const headerHeight = useHeaderHeight();
  const stacked = useStacked();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const fontScale = Math.min(useWindowDimensions().fontScale, 2);
  const editorRef = useRef<NoteEditorHandle>(null);
  // DOM 컴포넌트 ref는 첫 렌더부터 Proxy다 — 웹뷰가 핸들을 등록하기 전엔 메서드가 없어 부르면 TypeError(리뷰 PR 1525)
  const editorNow = () => (typeof editorRef.current?.blur === 'function' ? editorRef.current : null);
  const dictRef = useRef<{ commitNow: () => void } | null>(null);
  const t0 = useRef(Date.now());
  const [ui, setUi] = useState<NoteUi>({ locked: true, state: { kind: 'idle' }, page: { localId: '' }, notice: null, book: null, rows: [], chips: false, status: null });
  const [keyboard, setKeyboard] = useState(false);
  const [list, setList] = useState<'closed' | 'loading' | 'ok' | 'fail'>('closed');
  const [failure, setFailure] = useState<(typeof FAILURE_NOTICE)[keyof typeof FAILURE_NOTICE] | null>(null); // 말로 쓰기 실패 안내

  const [ctl] = useState(() =>
    noteScreen({
      bookId,
      noteId,
      ns: studyNoteSync({ kv: AsyncStorage, userId, bookId, api: studyNotes }),
      api: studyNotes,
      shelf: study.shelf,
      editor: editorNow,
      commitNow: () => dictRef.current?.commitNow(),
      ask: askConflict,
      ui: (patch) => setUi((u) => ({ ...u, ...patch })),
      log: __DEV__ ? (kind) => console.log('[note] save', kind) : undefined,
    }),
  );

  function askConflict(_server: StudyNoteView): Promise<'both' | 'mine' | 'theirs'> {
    editorNow()?.blur();
    Keyboard.dismiss();
    return new Promise((resolve) =>
      Alert.alert(
        CONFLICT_TITLE,
        CONFLICT_BODY,
        [
          { text: '둘 다 남기기', isPreferred: true, onPress: () => resolve('both') },
          { text: '이 기기 것 유지', onPress: () => resolve('mine') },
          { text: '그쪽 불러오기', onPress: () => resolve('theirs') },
        ],
        { cancelable: false },
      ),
    );
  }

  const dict = useDictation({
    hints: speechHints(ui.book),
    onText: (t) => ctl.spoken(t),
    onFailure: (f) => setFailure(FAILURE_NOTICE[f]),
  });
  dictRef.current = dict;
  const listening = dict.state !== 'idle';

  useEffect(() => {
    void ctl.mount();
    return () => ctl.leave();
  }, [ctl]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => ctl.appState(s));
    const show = Keyboard.addListener('keyboardWillShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboard(false));
    return () => {
      sub.remove();
      show.remove();
      hide.remove();
    };
  }, [ctl]);

  async function startDictation() {
    editorNow()?.blur();
    Keyboard.dismiss();
    await nextTick();
    await dict.start();
  }

  async function openList() {
    editorNow()?.blur();
    Keyboard.dismiss();
    setList('loading');
    try {
      await ctl.refreshRows();
      setList('ok');
    } catch {
      setList('fail');
    }
  }

  const pick = (target: { id: number } | 'new') => {
    setList('closed');
    void ctl.open(target);
  };

  const onPage = 'id' in ui.page ? ui.page.id : null;
  const headerRight = () => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="필기 목록"
      onPress={() => void openList()}
      style={({ pressed }) => [{ minHeight: layout.hit, minWidth: layout.hit, paddingHorizontal: space[2], justifyContent: 'center' }, pressed && { opacity: 0.7 }]}
    >
      <Txt v="key">목록</Txt>
    </Pressable>
  );
  const barRow = { width: '100%', flexDirection: 'row', alignItems: 'center', gap: space[2] } as const;

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: color.bg }}>
      <Stack.Screen options={{ title: ui.book?.title ?? '공부 필기', headerRight }} />
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={0} style={{ flex: 1 }}>
        <View style={[readColumn, { flex: 1, paddingHorizontal: layout.gutter, paddingTop: headerHeight }]}>
          {ui.notice || failure ? (
            <View style={{ paddingTop: space[3] }}>
              {ui.notice ? (
                <Notice message={ui.notice} />
              ) : failure ? (
                <Notice
                  message={failure.message}
                  tone={failure.tone}
                  action={failure.settings ? { label: '설정 열기', onPress: () => void Linking.openSettings() } : undefined}
                />
              ) : null}
            </View>
          ) : null}
          <NoteEditor
            ref={editorRef}
            theme={{ ...palette[scheme], fontSize: 17 * fontScale, lineHeight: 28 * fontScale }}
            locked={ui.locked || listening}
            onReady={async () => {
              if (__DEV__) console.log('[note] ready', `${Date.now() - t0.current}ms`);
              ctl.ready();
            }}
            onLocked={async () => ctl.locked()}
            onChange={async (k, title, body) => {
              // 안내는 다음 실제 편집에 걷는다 — 제어기가 notice를 걷고, 메아리(들은 말 · 잠금 · 같은 글)는 'echo'라 남는다
              if (ctl.change(k, title, body) === 'edit') setFailure(null);
            }}
            onNotice={async (kind) => setUi((u) => ({ ...u, notice: kind === 'photo-paste' ? PHOTO_PASTE : PHOTO_LOCKED }))}
            onError={async (message) => console.warn('[note] dom error', message)}
            dom={{ style: { flex: 1 }, containerStyle: { flex: 1 }, scrollEnabled: false, hideKeyboardAccessoryView: true, contentInsetAdjustmentBehavior: 'never' }}
          />
        </View>
        {/* 아래 막대 — KeyboardAvoidingView 안의 보통 View(REQ-136) · bg + 위 hairline. 칩 · 상태 줄 · 키 줄 */}
        <View style={{ backgroundColor: color.bg, borderTopWidth: 0.5, borderTopColor: color.line, paddingVertical: space[2] }}>
          <View style={[readColumn, { paddingHorizontal: layout.gutter, gap: space[2] }]}>
            {ui.chips && !listening ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] }}>
                <Txt v="foot" w={500} style={{ color: color.text2 }}>
                  이어 쓰기
                </Txt>
                {ui.rows.slice(0, 3).map((r) => (
                  <Button key={r.id} kind="outline" tight label={noteLabel(r.title, r.preview)} onPress={() => pick({ id: r.id })} />
                ))}
              </View>
            ) : null}
            {ui.status ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 22 }}>
                <Txt v="foot" accessibilityLiveRegion="polite" style={{ flex: 1, color: ui.status.tone === 'error' ? color.danger : color.text2 }}>
                  {ui.status.text}
                </Txt>
                {ui.status.retry ? (
                  ui.state.kind === 'conflict' ? (
                    <Button kind="text" label="다시 고르기" onPress={() => ctl.rechoose()} />
                  ) : (
                    <Button kind="text" label="다시 저장" onPress={() => void ctl.saveNow()} />
                  )
                ) : null}
              </View>
            ) : null}
            <Swap on={listening} dist={SWAP.still}>
              {listening ? (
                <View style={[barRow, stacked && { flexWrap: 'wrap' }]}>
                  <Button kind="outline" full icon="stop.fill" label="멈추기" busy={dict.state !== 'listening'} onPress={dict.stop} />
                  <View style={stacked ? { flexBasis: '100%' } : { flex: 1, marginLeft: space[1] }}>
                    <Txt v="aux" numberOfLines={2} accessible={false} style={{ color: color.text2 }}>
                      {dict.live || '듣는 중이에요 — 멈추면 필기 끝에 붙여요'}
                    </Txt>
                  </View>
                </View>
              ) : (
                <View style={barRow}>
                  {keyboard ? (
                    <Button
                      kind="outline"
                      full
                      tight
                      label="키보드 내리기"
                      onPress={() => {
                        editorNow()?.blur();
                        Keyboard.dismiss();
                      }}
                    />
                  ) : null}
                  {!keyboard && dict.ready ? (
                    <Button kind="outline" full iconOnly icon="mic" label="말로 쓰기" disabled={ui.locked} accessibilityHint="누르고 말하면 필기 끝에 붙여요" onPress={() => void startDictation()} />
                  ) : null}
                </View>
              )}
            </Swap>
          </View>
        </View>
      </KeyboardAvoidingView>

      <Sheet
        open={list !== 'closed'}
        onClose={() => setList('closed')}
        snap={['half', 'full']}
        footer={onPage !== null ? <Button kind="outline" full label="새 필기" onPress={() => pick('new')} /> : undefined}
      >
        {list === 'fail' ? (
          <Txt v="aux" style={{ color: color.text2 }}>
            목록을 불러오지 못했어요 — 잠시 뒤 다시 열어 주세요
          </Txt>
        ) : list === 'ok' && ui.rows.length === 0 ? (
          <Txt v="aux" style={{ color: color.text2 }}>
            아직 쓴 필기가 없어요
          </Txt>
        ) : (
          <RowGroup>
            {ui.rows.map((r) => (
              <Row
                key={r.id}
                title={noteLabel(r.title, r.preview)}
                meta={`${noteDateLabel(r.updatedAt)} · ${r.chars}자`}
                selected={r.id === onPage}
                onPress={() => (r.id === onPage ? setList('closed') : pick({ id: r.id }))}
              />
            ))}
          </RowGroup>
        )}
      </Sheet>
    </SafeAreaView>
  );
}
