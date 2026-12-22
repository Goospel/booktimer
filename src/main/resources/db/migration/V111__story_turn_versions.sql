-- V111 — 여백 쪽지 차례의 이전 글(설계 2026-12-13-margin-owl-chat §18.3). TEXT(64KB)면 긴 답 하나를 두세 번 고쳐도 넘는다.
-- MEDIUMTEXT(16MB) — 운영 상한은 NoteTurns.JSON_MAX_BYTES(256KB) 바이트 검사가 맡는다. H2(MODE=MySQL)는 TEXT · MEDIUMTEXT를 같게 본다(V99 주석) — 열 꼴은 MySQL에서 잰다(U-511).
ALTER TABLE story MODIFY turns_json MEDIUMTEXT NULL;
