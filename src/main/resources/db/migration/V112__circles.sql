-- V112 — 앱 안 모임 S1(설계 2026-12-15-in-app-moim §7.1): 모임 · 회원 줄 · 모임 글 표시(blog_post.circle_id).
-- users FK가 둘 생긴다(circle.host_user_id · circle_member.user_id) — AccountService.purge와 FlywayMigrationTest 목록에 함께 더했다.
-- 기다릴 수 있는 blog_post 바꾸기(메타데이터 잠금)를 맨 앞에 — 거기서 멈춰도 만든 표가 없다(V106 · V108과 같은 까닭). FK는 표를 만든 뒤에.
alter table blog_post add column circle_id bigint null;
create index ix_blog_post_circle_feed on blog_post (circle_id, published_at, id);
create table circle (
    id             bigint        not null auto_increment,
    name           varchar(40)   not null,
    intro          varchar(1000) not null,
    starts_on      date          not null,  -- 첫 주 월요일(표시 · 알림 시작)
    ends_on        date          null,      -- 마지막 날 · null = 주간 알림 없음 · 방은 이 뒤에도 열린다
    join_until     date          null,      -- 모집 마지막 날(KST · 그날 포함) · null = 모집 안 함
    seats          int           null,      -- 표시용 정원(유료 모임만)
    product_id     varchar(100)  null,      -- IAP 상품 id(유료 모임) · null = 무료
    join_code_hash char(64)      null,      -- S3 조건부(초대 코드) · 지금은 늘 null
    host_user_id   bigint        null,      -- 진행자(관리자가 번호로 지정) · 탈퇴하면 null(모임은 남는다)
    created_at     datetime(6)   not null,
    primary key (id),
    constraint uq_circle_product unique (product_id),
    constraint fk_circle_host foreign key (host_user_id) references users (id)
);
create table circle_member (
    id        bigint      not null auto_increment,
    circle_id bigint      not null,
    user_id   bigint      not null,
    source    varchar(10) not null,  -- IAP | CODE | GRANT (진행자는 GRANT)
    sandbox   boolean     not null default false,
    joined_at datetime(6) not null,
    primary key (id),
    constraint uq_circle_member unique (circle_id, user_id),
    constraint fk_cm_circle foreign key (circle_id) references circle (id),
    constraint fk_cm_user foreign key (user_id) references users (id)
);
alter table blog_post add constraint fk_blog_post_circle foreign key (circle_id) references circle (id);
