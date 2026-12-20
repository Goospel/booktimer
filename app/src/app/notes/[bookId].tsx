// 공부 필기 화면(설계 2026-12-21 §5.7) — T2 뼈대: DOM 편집기를 그리고 편집을 로그로만 본다(저장 연결은 T6b).
import { Stack, useLocalSearchParams } from 'expo-router';
import { useRef } from 'react';
import { KeyboardAvoidingView, useColorScheme, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { readColumn } from '../../components/ui';
import NoteEditor, { type NoteEditorHandle } from '../../studyNotes/NoteEditor';
import { color, layout, palette } from '../../theme/tokens';

export default function StudyNote() {
  const { bookId } = useLocalSearchParams<{ bookId: string }>();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const fontScale = Math.min(useWindowDimensions().fontScale, 2);
  const editorRef = useRef<NoteEditorHandle>(null);
  const t0 = useRef(Date.now());
  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: color.bg }}>
      <Stack.Screen options={{ title: '공부 필기' }} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View style={[readColumn, { flex: 1, paddingHorizontal: layout.gutter }]}>
          <NoteEditor
            ref={editorRef}
            theme={{ ...palette[scheme], fontSize: 17 * fontScale, lineHeight: 28 * fontScale }}
            locked={false}
            onReady={async () => {
              if (__DEV__) console.log('[note] ready', `${Date.now() - t0.current}ms`, bookId);
              editorRef.current?.load(1, '', '');
            }}
            onLocked={async () => undefined}
            onChange={async (key, title, body) => {
              if (__DEV__) console.log('[note] change', key, title.length, body.length);
            }}
            onNotice={async () => undefined}
            onError={async (message) => console.warn('[note] dom error', message)}
            dom={{ style: { flex: 1 }, containerStyle: { flex: 1 }, scrollEnabled: false, hideKeyboardAccessoryView: true, contentInsetAdjustmentBehavior: 'never' }}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
