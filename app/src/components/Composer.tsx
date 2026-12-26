// 쪽지 채팅 입력칸(여백 채팅 설계 2026-12-13 §5.4 · 시안 23 ② · ③ · ⑤). 화면의 입력칸은 이것 하나다(REQ-730).
// 비제어다 — defaultValue만 받고 글은 onType으로 따라간다(한글 조합 보호). 다시 마운트는 화면이 key로만 한다.
// 접힘(알약) ↔ 펼침(칸 + 도구 줄) ↔ 고치는 중(머리 줄 + 남은 높이 전부)은 같은 TextInput의 모양만 바꾼다 — 자리(자식 순서)를 옮기지 않는다.
// 이 파일은 올빼미 쪽 글을 모른다 — 받는 것은 입력칸 글 · 자리글자 · 힌트뿐이다(REQ-729 ④).
import { type RefObject, useState } from 'react';
import { Pressable, Text, TextInput, type TextInputInstance, useWindowDimensions, View } from 'react-native';

import { color, layout, radius, space, stageStyle } from '../theme/tokens';
import { Icon } from './Icon';
import { Button, Swap, Txt, useBold, useStacked } from './ui';
import { composerHeight, mirrorText } from '../lib/chat';
import { SWAP } from '../lib/motion';

type ComposerProps = {
  inputRef: RefObject<TextInputInstance | null>;
  initial: string;
  typed: string;
  placeholder: string;
  maxLength: number;
  /** 고치는 중 머리 줄(editHead) — null이면 보통 입력칸 */
  editing: string | null;
  /** 옮긴 문장을 고치는 중이고 비었다 — 카메라 힌트 */
  cameraHint: boolean;
  hint: string;
  locked: boolean;
  sendOn: boolean;
  /** 말로 쓰기 키를 보인다(인식기 준비 · 옮긴 문장 고치는 중이 아님) */
  mic: boolean;
  micOff: boolean;
  /** 듣는 중 막대 */
  listen: { busy: boolean; live: string; onStop: () => void };
  onType: (t: string) => void;
  onSend: () => void;
  onDone: () => void;
  onMic: () => void;
  onCaret: (end: number) => void;
  onFocused: () => void;
};

const SEND = 36; // 보내기 원(시안 ② .send) — 누름 자리는 hitSlop으로 44
const PILL = 40;

function SendKey({ on, onPress }: { on: boolean; onPress: () => void }) {
  const slop = (layout.hit - SEND) / 2;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="보내기"
      accessibilityState={{ disabled: !on }}
      disabled={!on}
      hitSlop={slop}
      onPress={onPress}
      style={({ pressed }) => [
        { width: SEND, height: SEND, borderRadius: SEND / 2, alignItems: 'center', justifyContent: 'center' },
        on ? { backgroundColor: color.signal } : { borderWidth: 1, borderColor: color.line },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Icon name="arrow.up" size={16} tint={on ? color.onFill : color.text2} />
    </Pressable>
  );
}

function MicKey({ off, onPress }: { off: boolean; onPress: () => void }) {
  const slop = (layout.hit - SEND) / 2;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="말로 쓰기"
      accessibilityHint="누르고 말하면 입력칸 끝에 붙여요"
      accessibilityState={{ disabled: off }}
      disabled={off}
      hitSlop={slop}
      onPress={onPress}
      style={({ pressed }) => [{ width: SEND, height: SEND, alignItems: 'center', justifyContent: 'center' }, (pressed || off) && { opacity: pressed ? 0.7 : 0.4 }]}
    >
      <Icon name="mic" size={18} tint={color.text2} />
    </Pressable>
  );
}

export function Composer(p: ComposerProps) {
  const bold = useBold();
  const stacked = useStacked();
  const [focused, setFocused] = useState(false);
  const [heardLines, setHeardLines] = useState(0);
  // 비제어 multiline은 iOS(새 아키텍처)에서 스스로 자라지 않는다(U-490 실기기) — 숨은 거울 글의 높이를 받아 높이를 준다. 다시 마운트(key)면 처음 값으로 돌아간다
  const [contentH, setContentH] = useState<number | null>(null);
  const heardMax = 44 * Math.min(useWindowDimensions().fontScale, 2); // 들은 말 두 줄(aux 15/22 · 큰 글자 상한 2)
  const { locked } = p; // 듣는 중 — 입력칸 잠금은 이 파일 한 곳(REQ-509)
  const editing = p.editing !== null;
  const open = focused || p.typed !== '' || editing || locked;
  const keys = !open; // 접힌 알약 양옆 키
  // 펼친 입력칸과 거울 글이 같은 글꼴 · 여백을 쓴다 — 어긋나면 잰 높이가 틀린다
  const openText = [stageStyle('body', { bold }), { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12 }];

  const stopBar = (
    <View style={{ width: '100%', flexDirection: 'row', flexWrap: stacked ? 'wrap' : 'nowrap', alignItems: 'center', gap: space[2] }}>
      <Button kind="outline" full icon="stop.fill" label="멈추기" busy={p.listen.busy} onPress={p.listen.onStop} />
      {/* 들은 말 — 끝말이 보이게 아래에 붙이고 넘친 앞은 위로 자른다(옛 쪽지 막대 그대로) */}
      <View style={[{ maxHeight: heardMax, overflow: 'hidden', justifyContent: 'flex-end' }, stacked ? { flexBasis: '100%' } : { flex: 1, marginLeft: space[1] }]}>
        <Txt v="aux" accessible={false} onTextLayout={(e) => setHeardLines(e.nativeEvent.lines.length)} style={{ color: color.text2 }}>
          {p.listen.live || '듣는 중이에요 — 멈추면 입력칸 끝에 붙여요'}
        </Txt>
        {heardLines > 2 ? (
          <Txt v="aux" accessible={false} style={{ position: 'absolute', left: 0, top: 0, paddingRight: 3, backgroundColor: color.bg, color: color.text2 }}>
            …
          </Txt>
        ) : null}
      </View>
    </View>
  );
  const toolRow = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: layout.hit }}>
      {p.mic ? <MicKey off={p.micOff} onPress={p.onMic} /> : null}
      <Txt v="foot" style={{ color: color.text2, flex: 1 }}>
        {p.hint}
      </Txt>
      {editing ? null : <SendKey on={p.sendOn} onPress={p.onSend} />}
    </View>
  );

  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2], flex: editing ? 1 : undefined }}>
      {keys && p.mic ? <MicKey off={p.micOff} onPress={p.onMic} /> : null}
      <View style={{ flex: 1, alignSelf: 'stretch' }}>
        {editing ? (
          <View style={{ minHeight: layout.hit, flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <Txt v="aux" style={{ color: color.text2, flex: 1 }} accessibilityRole="header">
              {p.editing}
            </Txt>
            {/* 듣는 중엔 잠근다 — 대상이 바뀌면 들은 말이 다른 글에 붙는다 */}
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: locked }} disabled={locked} onPress={p.onDone} style={({ pressed }) => [{ minHeight: layout.hit, minWidth: layout.hit, justifyContent: 'center', alignItems: 'flex-end' }, (pressed || locked) && { opacity: pressed ? 0.7 : 0.4 }]}>
              <Txt v="key" w={500}>
                완료
              </Txt>
            </Pressable>
          </View>
        ) : null}
        {editing && p.cameraHint ? (
          <Txt v="foot" style={{ color: color.text2, marginBottom: space[2] }}>
            카메라로 옮길 땐 밑줄 친 문장만 틀 안에 들어오게 가까이 비춰 주세요
          </Txt>
        ) : null}
        <TextInput
          ref={p.inputRef}
          accessibilityLabel={p.editing ?? '입력칸'}
          placeholder={p.placeholder}
          placeholderTextColor={color.text2}
          maxFontSizeMultiplier={2}
          maxLength={p.maxLength}
          editable={!locked}
          multiline
          scrollEnabled
          textAlignVertical="top"
          defaultValue={p.initial}
          onChangeText={p.onType}
          onSelectionChange={(e) => p.onCaret(e.nativeEvent.selection.end)}
          onFocus={() => {
            setFocused(true);
            p.onFocused();
          }}
          onBlur={() => setFocused(false)}
          style={
            open
              ? [...openText, { color: color.ink, backgroundColor: color.bg2, borderRadius: radius.l }, { flex: editing ? 1 : undefined, height: composerHeight(contentH, editing) }]
              : [stageStyle('aux', { bold }), { color: color.ink, backgroundColor: color.bg2, borderRadius: PILL / 2, paddingHorizontal: space[4], paddingTop: 9, paddingBottom: 9, minHeight: PILL, maxHeight: PILL }]
          }
        />
        {/* 숨은 거울 글 — 새 아키텍처 iOS는 높이를 고정하면 onContentSizeChange가 안 온다(U-490 실기기 2026-12-15). 입력칸과 같은 글꼴 · 여백으로 높이만 잰다 */}
        {open && !editing ? (
          <Text
            pointerEvents="none"
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            maxFontSizeMultiplier={2}
            onLayout={(e) => setContentH(e.nativeEvent.layout.height)}
            style={[...openText, { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 }]}
          >
            {mirrorText(p.typed) || p.placeholder}
          </Text>
        ) : null}
        {open ? (
          <Swap on={locked} dist={SWAP.still}>
            {locked ? stopBar : toolRow}
          </Swap>
        ) : null}
      </View>
      {keys ? <SendKey on={p.sendOn} onPress={p.onSend} /> : null}
    </View>
  );
}
