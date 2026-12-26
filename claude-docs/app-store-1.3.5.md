# Hootnote 1.3.5 — App Store 제출 글

> ✅ 2026-12-26 14:34 KST 출시(대한민국) — 심사 제출 12-25 01:00 · 통과 12-25 14:23 KST. 제출 때 App Store에 나와 있던 판은 1.3.3이다 — 1.3.4 (8)는 TestFlight에만 올라갔고 심사에 낸 적이 없다(App Store Connect 「앱 심사」 이력 1건 = 1.3.3). 그래서 출시 노트에 1.3.4의 붙여넣기 고침도 넣는다.

## 출시 노트 (「이 버전의 새로운 기능」)

```text
책을 읽는 동안에도, 공부하는 동안에도 곁에 있을게요.

• 작은 타이머 창 — 시간을 재다가 다른 앱으로 가면 타이머가 작은 창으로 떠 있어요. 창에서 바로 멈추고 다시 시작할 수 있어요.
• 공부 필기 — 공부 책마다 필기를 남길 수 있어요. 웹에서 쓰던 필기도 앱에서 이어 써요.
• 긴 문장을 붙여 넣으면 글씨가 검고 작게 보이던 문제를 고쳤어요.
• 홈 화면 위쪽을 더 단정하게 다듬었어요.
```

## 심사 메모 (Apple 심사자가 읽는 글 — 영어)

1.3.3 메모의 1)~7)은 그대로 두고, 맨 앞 한 줄(1.3.3 정보 요청 답)을 지운 뒤 아래를 맨 앞에 넣는다.

```text
What is new in 1.3.5

A) Picture in Picture reading timer (screen recording attached)
- To see it: Home > "읽기 시작" (Start reading), then go to the Home Screen. A small window with the running timer appears over other apps.
- The pause/play button in the window stops the timer or starts a new one. The close button only closes the window.
- UIBackgroundModes "audio" is used only for this window: the timer is drawn with AVPictureInPictureController (sample buffer content source), which needs this mode. The audio session is active only while the timer is in use and mixes with other audio. The app plays no sound.

B) CallKit
- Only CXCallObserver is used, to learn the moment a phone call begins while the window is shown, so that the reading timer stops. The app has no calling feature and does not store or send any call information.

C) Study notes
- On Home, swipe right to open the study screen, add a book, then tap "필기" (Notes). Notes are private to the user's account.
```

### 우리말 뜻

- **A) 작은 타이머 창** — 홈에서 「읽기 시작」을 누르고 홈 화면으로 나가면 다른 앱 위에 타이머 창이 뜬다. 창의 멈춤 · 재생 단추는 측정을 멈추거나 새로 시작하고, 닫기 단추는 창만 닫는다. 「audio」 백그라운드 모드는 이 창을 그리는 데만 쓴다. 다른 소리와 섞이게 잡고, 앱은 소리를 틀지 않는다.
- **B) CallKit** — 창이 떠 있을 때 전화가 온 순간을 알아 측정을 멈추는 데만 쓴다. 통화 기능이 없고 통화 정보를 저장하거나 보내지 않는다.
- **C) 공부 필기** — 홈에서 오른쪽으로 밀어 공부 화면을 열고, 책을 담은 뒤 「필기」를 누른다. 필기는 본인만 본다.

## 그 밖의 제출 값

- 출시 방식: 1.3.3과 같은 「수동으로 버전 출시」 — 승인 뒤 [출시]는 사용자가 정한다.
- 판매 국가: 대한민국 1곳(174곳 사용 불가 — 중국 본토 포함).
- 빌드: 1.3.5 (14).
- 첨부: PiP 창이 뜨는 화면 녹화 15초(2026-12-25 TestFlight판 · 목소리를 빼고 지역 이름이 든 날씨 칸을 가린 사본).
- 스크린샷(2026-12-25 사용자 요청): 순서를 뒤집고 iPhone 상단 바(시간 · 배터리)를 지웠다. iPhone = 홈 → 책 → 질문 → 여백, iPad = 홈 → 서재 → 책 → 질문. 홈 두 장은 1.3.5에서 빠진 머리 글(날짜 · 「오늘」)을 지우고 그 높이 52pt만큼 올려 실제 화면(녹화 프레임과 줄 위치 대조)에 맞췄다.
- 설명 · 키워드 · 개인정보 답: 1.3.3 값 그대로.
