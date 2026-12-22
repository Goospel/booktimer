-- V110 — 여백 채팅: 쪽지의 차례 문서(설계 2026-12-13-margin-owl-chat §5.1). text는 차례를 이은 값으로 계속 둔다(읽는 곳 17곳 무변경).
-- 엔티티는 @Column(length)로 선언한다(@Lob이면 H2 validate가 깨진다 — V104 주석). NULL = 옛 쪽지(읽을 때 글 전체를 차례 하나로 본다).
ALTER TABLE story ADD COLUMN turns_json TEXT NULL;
