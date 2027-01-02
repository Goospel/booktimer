# Hootnote 1.3.6 — App Store 제출 글

> 2027-01-02 13:25 KST 심사 제출 — 「심사 대기 중」(사용자 「3장 빼고 제출해」). 제출 때 App Store에 나와 있던 판은 1.3.5다. 1.3.5 뒤에 앱에서 달라진 것은 여백 채팅 하나이고, 네이티브는 그대로다(지문 `889d130ef359`).

## 출시 노트 (「이 버전의 새로운 기능」)

```text
여백이 올빼미와 나누는 대화가 됐어요.

• 적은 생각과 받은 질문이 차례대로 쌓여요. 어느 질문에 답한 글인지 바로 보여요.
• 생각을 보내면 올빼미가 이어서 물어요. 답은 언제나 내가 써요.
• 지난 글을 누르면 이어 쓰고, 길게 누르면 고칠 수 있어요.
```

「이어서 물어요」는 AI 질문에 동의했고 인터넷에 연결돼 있으며 횟수가 남았고 글이 30자 이상일 때다(`app/src/lib/chat.ts` `nextAi`).

## 심사 메모 (Apple 심사자가 읽는 글 — 영어)

아래를 맨 앞에 넣고 1.3.5 메모를 이어 붙였다(모두 3,776자 · 한도 4,000자). 1.3.5 메모에서 네 곳을 고쳤다: 제목 「What is new in 1.3.5」 → 「Added in 1.3.5」 · 「(screen recording attached)」 삭제(첨부는 새 버전으로 이어지지 않는다) · 2) b)와 c)의 쪽지 쓰기 · 질문 답하기 설명을 채팅 화면에 맞춤.

```text
What is new in 1.3.6

- The note screen ("여백", Margin) is now laid out as a conversation. The user's own text and the AI-generated questions appear in order. Every question is labeled "AI".
- The AI only asks questions. It never writes text for the user. It is used only after the user agrees in the app, as before.
- No new permissions, SDKs or data collection.
```

### 우리말 뜻

- 쪽지 화면이 대화 꼴로 바뀌었다. 내 글과 AI 질문이 차례대로 보이고, 질문마다 「AI」 표시가 있다.
- AI는 질문만 하고 글을 대신 쓰지 않는다. 전과 같이 앱에서 동의한 뒤에만 쓰인다.
- 새 권한 · 새 SDK · 새로 모으는 정보가 없다.

## 스크린샷 — 옛 화면 3장을 뺐다(5장)

2027-01-02에 App Store에 걸린 8장을 열어 확인했다. 아래 3장은 1.3.6에서 없어진 화면(질문 시트 · 질문 띠 · 「질문 보기」/「꼬리 질문」 단추)이라 1.3.6에서만 뺐다(사용자 결정). 스토어 그림에 새 채팅 화면은 아직 없다.

| 기기 | 그대로 썼다 | 뺐다 |
|---|---|---|
| iPhone | 홈 · 책 | 질문 · 여백 |
| iPad | 홈 · 서재 · 책 | 질문 |

## 그 밖의 제출 값

- 빌드: 1.3.6 (15).
- 출시 방식: 전과 같은 「수동으로 버전 출시」 — 승인 뒤 [출시]는 사용자가 정한다.
- 판매 국가 · 설명 · 키워드 · 개인정보 답: 1.3.5 값 그대로.
