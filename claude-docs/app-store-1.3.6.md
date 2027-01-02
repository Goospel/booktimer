# Hootnote 1.3.6 — App Store 제출 글 (초안)

> 2027-01-02에 쓴 초안 — 아직 제출하지 않았다. 지금 App Store에 나와 있는 판은 1.3.5다. 1.3.5 뒤에 앱에서 달라진 것은 여백 채팅 하나이고, 네이티브는 그대로다(지문 `889d130ef359`).

## 출시 노트 (「이 버전의 새로운 기능」)

```text
여백이 올빼미와 나누는 대화가 됐어요.

• 적은 생각과 받은 질문이 차례대로 쌓여요. 어느 질문에 답한 글인지 바로 보여요.
• 생각을 보내면 올빼미가 이어서 물어요. 답은 언제나 내가 써요.
• 지난 글을 누르면 이어 쓰고, 길게 누르면 고칠 수 있어요.
```

「이어서 물어요」는 AI 질문에 동의했고 인터넷에 연결돼 있으며 횟수가 남았고 글이 30자 이상일 때다(`app/src/lib/chat.ts` `nextAi`).

## 심사 메모 (Apple 심사자가 읽는 글 — 영어)

1.3.5 메모의 A) ~ C)와 1.3.3 메모의 1) ~ 7)은 그대로 두고, 아래를 맨 앞에 넣는다.

```text
What is new in 1.3.6

- The note screen ("여백", Margin) is now laid out as a conversation. The user's own text and the AI-generated questions appear in order. Every question is labeled "AI".
- To see it: open a book, tap "여백에 글쓰기" (Write in the margin), type a thought and send it.
- The AI only asks questions. It never writes text for the user. It is used only after the user gives consent in the app, as in earlier versions.
- No new permissions, SDKs or data collection in this version.
```

### 우리말 뜻

- 쪽지 화면이 대화 꼴로 바뀌었다. 내 글과 AI 질문이 차례대로 보이고, 질문마다 「AI」 표시가 있다.
- 보는 법: 책을 열고 「여백에 글쓰기」를 누른 뒤 생각을 적어 보낸다.
- AI는 질문만 하고 글을 대신 쓰지 않는다. 전과 같이 앱에서 동의한 뒤에만 쓰인다.
- 새 권한 · 새 SDK · 새로 모으는 정보가 없다.

## 스크린샷 — 3장이 옛 화면이다

2027-01-02에 App Store에 걸린 8장을 열어 확인했다. 아래 3장은 1.3.6에서 없어진 화면(질문 시트 · 질문 띠 · 「질문 보기」/「꼬리 질문」 단추)이라 그대로 두면 앱과 다르다.

| 기기 | 그대로 쓴다 | 바꾸거나 뺀다 |
|---|---|---|
| iPhone | 홈 · 책 | 질문 · 여백 |
| iPad | 홈 · 서재 · 책 | 질문 |

- 바꾸기: TestFlight 1.3.6에서 채팅 화면을 iPhone 2장 · iPad 1장 찍는다.
- 빼기: 3장을 지우고 나머지 5장으로 낸다(찍을 것 없음).

## 그 밖의 제출 값

- 빌드: 1.3.6 (15).
- 출시 방식: 전과 같은 「수동으로 버전 출시」 — 승인 뒤 [출시]는 사용자가 정한다.
- 판매 국가 · 설명 · 키워드 · 개인정보 답: 1.3.5 값 그대로.
