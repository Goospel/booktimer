package com.booktimer.migration;

import com.booktimer.book.Book;
import com.booktimer.book.BookRepository;
import com.booktimer.book.BookStatus;
import com.booktimer.email.EmailToken;
import com.booktimer.email.EmailTokenRepository;
import com.booktimer.email.EmailTokenType;
import com.booktimer.story.Story;
import com.booktimer.story.StoryRepository;
import com.booktimer.user.AuthProvider;
import com.booktimer.user.Role;
import com.booktimer.user.User;
import com.booktimer.user.UserRepository;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Instant;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.test.context.TestPropertySource;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.JdbcTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Flyway 마이그레이션이 스키마를 관리함을 검증한다.
 *
 * <p>이전에는 {@code ddl-auto=update} + 기동 시 보정 코드(PasswordHashNullableSchemaFix)로
 * 스키마를 맞췄다. Flyway 도입 후엔 V1 마이그레이션이 스키마의 단일 소스다 — 이 테스트는
 * (1) V1이 적용됐고, (2) 소셜 계정(password_hash=null) INSERT가 되며, (3) 이메일 유니크가
 * 강제됨을 확인한다. H2(MySQL 모드)에서 마이그레이션이 실제로 실행되므로 SQL 자체도 검증된다.
 */
@SpringBootTest
@TestPropertySource(properties = {
        // 메인 스위트는 Flyway를 끄고 Hibernate로 스키마를 만들지만, 이 테스트만 Flyway를 켜서
        // 실제 마이그레이션을 전용 격리 DB(MySQL 모드)에 적용한다. ddl-auto=validate로 두어,
        // V1 스키마가 엔티티 매핑과 어긋나면(드리프트) 컨텍스트 로딩이 실패하도록 한다.
        "spring.flyway.enabled=true",
        "spring.jpa.hibernate.ddl-auto=validate",
        // Flyway(V2)가 세션 테이블을 만드므로 Spring Session 자동 초기화는 꺼서 CREATE 충돌을 막는다.
        "spring.session.jdbc.initialize-schema=never",
        "spring.datasource.url=jdbc:h2:mem:flyway_migration_test;MODE=MySQL;DB_CLOSE_DELAY=-1"
})
class FlywayMigrationTest {

    @Autowired
    Flyway flyway;

    @Autowired
    JdbcTemplate jdbcTemplate;

    @Autowired
    UserRepository userRepository;

    @Autowired
    EmailTokenRepository emailTokenRepository;

    @Autowired
    BookRepository bookRepository;

    @Autowired
    StoryRepository storyRepository;

    @Autowired
    com.booktimer.auth.ApiTokenRepository apiTokenRepository;

    @Autowired
    com.booktimer.user.TossLinkCodeRepository tossLinkCodeRepository;

    @Autowired
    com.booktimer.session.StudyDailyCheckRepository studyDailyCheckRepository;

    @Autowired
    com.booktimer.blog.QuoteBoxRepository quoteBoxRepository;

    // ── 책생글 B1b(V107) — 메인 스위트는 엔티티로 표를 만들어 마이그레이션의 길이 · 유일 제약을 못 본다 ──

    @Test
    @DisplayName("B1b · V107: attribution 505자 · text 1,000자 박스가 담기고, 같은 (owner_type, owner_id, label)은 둘째가 막힌다")
    void quote_box_lengths_and_owner_label_unique() {
        long owner = 770_001L;
        String attribution = "가".repeat(505);
        String text = "나".repeat(1_000);
        var first = quoteBoxRepository.saveAndFlush(com.booktimer.blog.QuoteBox.book(owner, 1, 1L, text, attribution, null, Instant.now()));
        assertThat(jdbcTemplate.queryForObject("SELECT attribution FROM quote_box WHERE id = ?", String.class, first.getId()))
                .isEqualTo(attribution);
        // 양성 대조 — 같은 주인의 다른 label은 담긴다(아래 실패가 유일 제약 때문임을 가른다)
        quoteBoxRepository.saveAndFlush(com.booktimer.blog.QuoteBox.book(owner, 2, 1L, "옮긴 문장", null, null, Instant.now()));

        assertThatThrownBy(() -> quoteBoxRepository.saveAndFlush(
                com.booktimer.blog.QuoteBox.book(owner, 1, 1L, "옮긴 문장", null, null, Instant.now())))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void v1_baseline_migration_is_applied() {
        boolean v1Applied = Arrays.stream(flyway.info().applied())
                .map(MigrationInfo::getVersion)
                .anyMatch(v -> v != null && v.getVersion().equals("1"));

        assertThat(v1Applied)
                .as("V1 baseline 마이그레이션이 적용되어야 한다")
                .isTrue();
    }

    @Test
    void social_account_with_null_password_can_be_persisted() {
        // password_hash 가 nullable이 아니면 여기서 제약 위반으로 실패한다.
        User social = User.ofOAuth("social@example.com", "소셜유저", "Asia/Seoul",
                Role.USER, AuthProvider.GOOGLE);

        User saved = userRepository.saveAndFlush(social);

        assertThat(saved.getId()).isNotNull();
        assertThat(saved.getPasswordHash()).isNull();
    }

    /**
     * V80 {@code uq_study_daily_check(user_id, check_date)} — 「하루 한 판정」 불변식의 최종 방어선.
     *
     * <p>여기(Flyway 스위트)에 있는 이유: 이 UNIQUE는 엔티티 {@code @Table}이 아니라 <b>마이그레이션에만</b>
     * 있다(이 레포는 DB를 제약의 단일 출처로 둔다 — {@code uk_users_login_id} 선례). 메인 스위트는
     * Hibernate가 엔티티 매핑에서 스키마를 만들어 <b>제약이 아예 없고, 없는 제약은 위반될 수도 없다</b>
     * — 거기 두면 영영 초록이 안 되는 공허한 테스트가 된다(T-169).
     */
    @Test
    void study_daily_check_unique_per_day_is_enforced() {
        User owner = userRepository.saveAndFlush(
                User.of("studycheck-dup@example.com", "hash", "닉", "Asia/Seoul", Role.USER));
        java.time.LocalDate date = java.time.LocalDate.of(2026, 8, 30);
        studyDailyCheckRepository.saveAndFlush(
                com.booktimer.session.StudyDailyCheck.of(owner, date, true));

        // 서비스는 조회-후-갱신으로 막지만, 경합에 진 두 번째 INSERT는 여기서 걸려야 한다.
        assertThatThrownBy(() -> studyDailyCheckRepository.saveAndFlush(
                com.booktimer.session.StudyDailyCheck.of(owner, date, false)))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void email_unique_constraint_is_enforced() {
        userRepository.saveAndFlush(
                User.of("dup@example.com", "hash", "닉1", "Asia/Seoul", Role.USER));

        assertThatThrownBy(() -> userRepository.saveAndFlush(
                User.of("dup@example.com", "hash", "닉2", "Asia/Seoul", Role.USER)))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    // ── login_id 무결성: onboarded ⟹ login_id IS NOT NULL (V15 CHECK, login-id-design PR-5) ──
    // 단순 NOT NULL은 OAuth와 충돌한다 — OAuth 사용자는 프로비저닝(INSERT) 시점엔 login_id가 없고
    // 온보딩에서 비로소 정한다. 그 전환 창에선 login_id=null이 정상이라, 조건부 불변식으로 좁힌다.

    @Test
    void onboarded_user_without_login_id_is_rejected() {
        // 온보딩 끝난 정식 계정인데 login_id가 비어 있으면 CHECK 위반이어야 한다.
        User u = User.of("onboarded-nologin@example.com", "hash", "닉", "Asia/Seoul", Role.USER);
        u.completeOnboarding();

        assertThatThrownBy(() -> userRepository.saveAndFlush(u))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void not_onboarded_user_without_login_id_is_allowed() {
        // OAuth 프로비저닝 직후 창 — 온보딩 전이면 login_id=null이 정상이다.
        User u = User.ofOAuth("pending-oauth@example.com", "소셜", "Asia/Seoul",
                Role.USER, AuthProvider.GOOGLE);

        User saved = userRepository.saveAndFlush(u);

        assertThat(saved.getId()).isNotNull();
        assertThat(saved.getLoginId()).isNull();
        assertThat(saved.isOnboarded()).isFalse();
    }

    // ── 이메일 인증 + 토큰(V31) — ddl-auto=validate라 컨텍스트 로딩만으로 엔티티↔스키마 드리프트가 잡힌다 ──

    @Test
    void new_user_defaults_to_email_unverified() {
        // V31의 email_verified 컬럼이 엔티티와 매핑되고, 신규 가입은 기본 미검증이어야 한다.
        // (기존 행 true 백필은 migration의 `update users set email_verified = true`가 담당 — V6 onboarded와 동일 패턴.)
        User u = User.of("verify-default@example.com", "hash", "닉", "Asia/Seoul", Role.USER);
        u.assignLoginId("vdefault");

        User saved = userRepository.saveAndFlush(u);

        assertThat(saved.isEmailVerified()).isFalse();
    }

    @Test
    void email_token_table_persists_under_flyway_schema() {
        // email_token 테이블(FK·컬럼)이 Flyway 스키마와 엔티티 매핑이 일치해야 저장된다(validate 모드).
        User owner = userRepository.saveAndFlush(
                userWithHandle("token-owner@example.com", "tokenowner"));
        EmailToken token = EmailToken.issue(owner, EmailTokenType.VERIFICATION,
                "a".repeat(64), Instant.parse("2026-06-12T00:00:00Z"));

        EmailToken saved = emailTokenRepository.saveAndFlush(token);

        assertThat(saved.getId()).isNotNull();
        assertThat(emailTokenRepository.findByTokenHash("a".repeat(64))).isPresent();
    }

    @Test
    void new_user_defaults_to_marketing_not_consented() {
        // V32의 marketing_email_consent 컬럼이 엔티티와 매핑되고(validate 모드 드리프트 검출), 신규 가입은
        // 기본 미동의(opt-in 불변식)여야 한다. email_verified와 달리 기존 행 백필(grandfather)이 없다 —
        // 동의한 적 없는 사용자를 동의로 채우는 건 동의 위조라, default false만 두고 update 백필을 하지 않는다.
        User u = User.of("nudge-default@example.com", "hash", "닉", "Asia/Seoul", Role.USER);
        u.assignLoginId("nudgedefault");

        User saved = userRepository.saveAndFlush(u);

        assertThat(saved.isMarketingEmailConsent()).isFalse();
        assertThat(saved.getMarketingConsentAt()).isNull();
        assertThat(saved.getLastNudgeSentAt()).isNull();
    }

    // ── 여백 (V56 story · V71 책 귀속) — 스키마↔엔티티 일치 + 은퇴한 열람 테이블·NOT NULL 승격 ──
    // 아래 두 테스트가 여기 있는 이유: 메인 스위트는 Hibernate가 엔티티에서 스키마를 만들므로
    // 「story_view가 드롭됐는가」는 애초에 관측할 수 없고(엔티티 자체가 없다), 「book_id가 NOT NULL인가」도
    // 엔티티 매핑을 그대로 되읽는 공허한 단언이 된다. V71이 실제로 적용된 스키마만이 이 둘을 증명한다.

    @Test
    void story_table_persists_under_flyway_schema() {
        // story 테이블(FK·컬럼)이 Flyway 스키마와 엔티티 매핑이 일치해야 저장된다(validate 모드).
        User author = userRepository.saveAndFlush(userWithHandle("story-author@example.com", "storyauthor"));
        Book book = Book.register(author, "여백이 열린 책", null, null, null, null, null, BookStatus.READING);
        book.makePublic();
        bookRepository.saveAndFlush(book);

        Story story = storyRepository.saveAndFlush(Story.of(author, "마이그레이션 검증 문장", book, "night"));

        assertThat(story.getId()).isNotNull();
    }

    @Test
    void v71_retires_story_view_and_v104_frees_book() {
        // V71: 열람 기록 은퇴(테이블 드롭). V71이 못 박은 book_id NOT NULL은 V104(책생글 M1 — C9)가 다시 풀었다. 둘 다 스키마에서 파생 단언.
        assertThat(jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES WHERE UPPER(TABLE_NAME) = 'STORY_VIEW'
                """, Integer.class))
                .as("story_view는 V71이 드롭했다 — 남아 있으면 죽은 테이블이 다음 사람의 인지 비용이 된다")
                .isZero();

        assertThat(jdbcTemplate.queryForObject("""
                SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
                WHERE UPPER(TABLE_NAME) = 'STORY' AND UPPER(COLUMN_NAME) = 'BOOK_ID'
                """, String.class))
                .as("책 없는 쪽지(C9) — 책을 지우면 연결만 푼다(BookService.delete → unlinkBook)")
                .isEqualTo("YES");
    }

    @Test
    void v77_story_shared_defaults_to_false_in_db() {
        // V77: 「함께 걸기」의 기본 꺼짐은 **DB가** 보장한다 — 앱을 거치지 않고 들어온 행(백필·수동 INSERT)도
        // 꺼져 있어야 「소급 노출 0」이라는 약속이 성립한다. 엔티티의 `= false` 초기화를 되읽는 것으로는
        // 이 층을 증명할 수 없으므로 스키마 기본값과 컬럼을 우회한 INSERT로 잰다.
        assertThat(jdbcTemplate.queryForObject("""
                SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
                WHERE UPPER(TABLE_NAME) = 'STORY' AND UPPER(COLUMN_NAME) = 'SHARED'
                """, String.class))
                .as("shared는 NOT NULL — 「모르는 상태」가 없어야 노출 판정이 3분기로 갈라지지 않는다")
                .isEqualTo("NO");

        User author = userRepository.saveAndFlush(userWithHandle("v77-author@example.com", "v77author"));
        Book book = Book.register(author, "V77 검증 책", null, null, null, null, null, BookStatus.READING);
        book.makePublic();
        bookRepository.saveAndFlush(book);
        jdbcTemplate.update("""
                INSERT INTO story (user_id, book_id, text, created_at, updated_at)
                VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, author.getId(), book.getId(), "shared를 안 적고 들어온 행");

        assertThat(jdbcTemplate.queryForObject(
                "SELECT shared FROM story WHERE text = ?", Boolean.class, "shared를 안 적고 들어온 행"))
                .as("default false — 기존 글은 전부 꺼진 채로 남는다(소급 노출 0)")
                .isFalse();
    }

    /**
     * V82 — 공부 측정에 붙는 책({@code study_session.book_id}).
     *
     * <p>메인 스위트는 Hibernate가 엔티티에서 스키마를 만들어 이 컬럼이 <b>항상</b> 존재하므로,
     * 「마이그레이션에 실제로 들어갔는가」는 여기서만 관측된다 — DDL을 빠뜨린 채 엔티티만 고치면
     * 전 스위트가 초록인 채 <b>운영 배포에서만</b> 깨진다.
     */
    @Test
    void v82_adds_nullable_book_id_to_study_session() {
        assertThat(jdbcTemplate.queryForObject("""
                SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
                WHERE UPPER(TABLE_NAME) = 'STUDY_SESSION' AND UPPER(COLUMN_NAME) = 'BOOK_ID'
                """, String.class))
                .as("책 없이 재는 것이 정당한 사용이고, 책을 지워도 시간은 남는다 — nullable이어야 한다")
                .isEqualTo("YES");
    }

    /**
     * V91 — 회당 시간 푸시 스케줄러가 분마다 {@code ended_at is null}로 공부 세션을 훑는다. 엔티티엔 인덱스
     * 선언이 없어 메인 스위트로는 안 보이고, 운영에 V91이 들어간 뒤엔 V91 안에서 못 고친다.
     */
    @Test
    void v91_indexes_study_session_ended_at() {
        assertThat(jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM INFORMATION_SCHEMA.INDEX_COLUMNS
                WHERE UPPER(TABLE_NAME) = 'STUDY_SESSION' AND UPPER(COLUMN_NAME) = 'ENDED_AT'
                  AND ORDINAL_POSITION = 1
                """, Integer.class))
                .as("ended_at이 선두 컬럼인 인덱스가 있어야 분당 후보 조회·방치 스윕이 풀스캔을 피한다")
                .isPositive();
    }

    /**
     * V107 — 탈퇴 정리({@code detachSourceUser — where source_user_id = ?})가 quote_box 전체를 훑지 않게. 엔티티엔 색인
     * 선언이 없어 메인 스위트로는 안 보이고, 운영에 V107이 들어간 뒤엔 V107 안에서 못 고친다 — V91과 같은 까닭.
     */
    @Test
    @DisplayName("B1b · V107: source_user_id가 선두 컬럼인 색인이 있다(탈퇴 정리가 quote_box 전체를 훑지 않게)")
    void v107_indexes_quote_box_source_user() {
        assertThat(jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM INFORMATION_SCHEMA.INDEX_COLUMNS
                WHERE UPPER(TABLE_NAME) = 'QUOTE_BOX' AND UPPER(COLUMN_NAME) = 'SOURCE_USER_ID'
                  AND ORDINAL_POSITION = 1
                """, Integer.class))
                .as("source_user_id가 선두 컬럼인 색인이 있어야 탈퇴 정리가 표 전체를 훑고 잠그지 않는다(MySQL REPEATABLE READ)")
                .isPositive();
    }

    /**
     * V108 — 문장 댓글. 시트 조회({@code where post_id = ? and sid in (…)})와 탈퇴 · 글 지우기가 표 전체를 훑지 않게 (post_id, sid)
     * 색인 · 본문 1,000자(UTF-16 상한을 서버가 먼저 막지만 DB도 같은 폭). 엔티티엔 색인 선언이 없어 메인 스위트로는 안 보인다(V91 · V107).
     */
    @Test
    @DisplayName("B2a · V108: blog_comment 본문 1,000자 · (post_id, sid) 색인 · blog_post.author_seen_comments_at")
    void v108_blog_comment_schema() {
        assertThat(jdbcTemplate.queryForObject("""
                SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS
                WHERE UPPER(TABLE_NAME) = 'BLOG_COMMENT' AND UPPER(COLUMN_NAME) = 'BODY'
                """, Integer.class)).isEqualTo(1000);
        assertThat(jdbcTemplate.queryForList("""
                SELECT UPPER(COLUMN_NAME) FROM INFORMATION_SCHEMA.INDEX_COLUMNS
                WHERE UPPER(TABLE_NAME) = 'BLOG_COMMENT' AND UPPER(INDEX_NAME) = 'IDX_BLOG_COMMENT_POST_SID'
                ORDER BY ORDINAL_POSITION
                """, String.class)).containsExactly("POST_ID", "SID");
        assertThat(jdbcTemplate.queryForObject("""
                SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
                WHERE UPPER(TABLE_NAME) = 'BLOG_POST' AND UPPER(COLUMN_NAME) = 'AUTHOR_SEEN_COMMENTS_AT'
                """, String.class)).isEqualTo("YES");
    }

    /**
     * V112 — 앱 안 모임(설계 2026-12-15-in-app-moim §7.1). 방 목록 색인 · 회원 줄 (모임, 사람) 유일 · 상품 id 유일 · 모임 글 FK —
     * 색인 · 상품 유일 · blog_post FK는 엔티티에 없어 메인 스위트로는 안 보인다.
     * 기능은 2026-12-21 보류로 되돌렸지만 V112는 운영에 적용돼 파일·표·탈퇴 정리를 남긴다 — V112.sql은 고치지 않는다(checksum).
     */
    @Test
    @DisplayName("모임 S1 · V112: 방 목록 색인 (circle_id, published_at, id) · 회원 줄 (circle_id, user_id) 유일 · product_id 유일 · blog_post.circle_id → circle FK")
    void v112_circle_schema() {
        assertThat(jdbcTemplate.queryForList("""
                SELECT UPPER(COLUMN_NAME) FROM INFORMATION_SCHEMA.INDEX_COLUMNS
                WHERE UPPER(TABLE_NAME) = 'BLOG_POST' AND UPPER(INDEX_NAME) = 'IX_BLOG_POST_CIRCLE_FEED'
                ORDER BY ORDINAL_POSITION
                """, String.class)).containsExactly("CIRCLE_ID", "PUBLISHED_AT", "ID");
        Long userId = userRepository.saveAndFlush(User.of("v112-host@example.com", "hash", "닉", "Asia/Seoul", Role.USER)).getId();
        String circle = "INSERT INTO circle (name, intro, starts_on, product_id, host_user_id, created_at) VALUES ('1기', '소개', '2027-01-11', ?, ?, NOW())";
        jdbcTemplate.update(circle, "v112.p1", userId);
        jdbcTemplate.update(circle, "v112.p2", userId); // 대조군 — 상품만 다르면 된다
        jdbcTemplate.update(circle, null, userId);      // 무료 모임 둘은 유일 위반이 아니다(NULL)
        jdbcTemplate.update(circle, null, userId);
        assertThatThrownBy(() -> jdbcTemplate.update(circle, "v112.p1", userId)).isInstanceOf(DataIntegrityViolationException.class);
        Long circleId = jdbcTemplate.queryForObject("SELECT id FROM circle WHERE product_id = 'v112.p1'", Long.class);
        String member = "INSERT INTO circle_member (circle_id, user_id, source, joined_at) VALUES (?, ?, 'GRANT', NOW())";
        jdbcTemplate.update(member, circleId, userId);
        assertThat(jdbcTemplate.queryForObject("SELECT sandbox FROM circle_member WHERE circle_id = ?", Boolean.class, circleId)).isFalse();
        assertThatThrownBy(() -> jdbcTemplate.update(member, circleId, userId)).isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbcTemplate.update("INSERT INTO blog_post (user_id, draft_body, draft_revision, circle_id, created_at, updated_at) "
                + "VALUES (?, '', 0, 99999999, NOW(), NOW())", userId)).isInstanceOf(DataIntegrityViolationException.class);
        jdbcTemplate.update("DELETE FROM circle_member WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM circle WHERE host_user_id = ?", userId);
        userRepository.deleteById(userId);
    }

    /**
     * V109 — 신고 · 가림 · 처리 기록 · 글쓰기 막기. 유일 제약(같은 신고자 · 같은 대상 하나) · detail 500자 · hide_note 2,000자 ·
     * hide_kind에 COPYRIGHT(9자)가 들어간다 · 탈퇴의 target_user_id 비우기가 표를 훑지 않게 색인 · 처리 기록엔 users FK 0
     * (purge가 건드리지 않는다 — 처리방침 5절 「그 처리 기록 … 3년」).
     */
    @Test
    @DisplayName("B2b · V109: (reporter, target_type, target_id)가 유일 · detail 500자 · hide_note 2,000자 · hide_kind에 COPYRIGHT(9자)가 들어간다 · target_user_id 색인")
    void v109_blog_safety_schema() {
        Long userId = userRepository.saveAndFlush(User.of("v109-report@example.com", "hash", "닉", "Asia/Seoul", Role.USER)).getId();
        String insert = "INSERT INTO blog_report (reporter_id, target_type, target_id, reason, status, created_at, updated_at) "
                + "VALUES (?, ?, ?, 'SPAM', 'OPEN', NOW(), NOW())";
        jdbcTemplate.update(insert, userId, "POST", 990001L);
        jdbcTemplate.update(insert, userId, "COMMENT", 990001L); // 대조군 — 종류만 다르면 된다
        assertThatThrownBy(() -> jdbcTemplate.update(insert, userId, "POST", 990001L))
                .isInstanceOf(DataIntegrityViolationException.class);
        jdbcTemplate.update("DELETE FROM blog_report WHERE target_id = 990001");
        userRepository.deleteById(userId);
        Map<String, Integer> widths = Map.of("BLOG_REPORT.DETAIL", 500, "BLOG_POST.HIDE_NOTE", 2000, "BLOG_COMMENT.HIDE_NOTE", 2000,
                "QUOTE_BOX.HIDE_NOTE", 2000, "BLOG_POST.HIDE_KIND", 10, "BLOG_COMMENT.HIDE_KIND", 10, "QUOTE_BOX.HIDE_KIND", 10);
        widths.forEach((col, width) -> assertThat(jdbcTemplate.queryForObject("""
                SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS
                WHERE UPPER(TABLE_NAME) = ? AND UPPER(COLUMN_NAME) = ?
                """, Integer.class, col.split("[.]")[0], col.split("[.]")[1])).as(col).isEqualTo(width));
        assertThat("COPYRIGHT".length()).isLessThanOrEqualTo(10);
        for (String col : List.of("USERS.BLOG_RESTRICTED_AT", "BLOG_COMMENT.HIDDEN_AT", "QUOTE_BOX.HIDDEN_AT")) {
            assertThat(jdbcTemplate.queryForObject("""
                    SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS WHERE UPPER(TABLE_NAME) = ? AND UPPER(COLUMN_NAME) = ?
                    """, String.class, col.split("[.]")[0], col.split("[.]")[1])).as(col).isEqualTo("YES");
        }
        assertThat(jdbcTemplate.queryForList("""
                SELECT UPPER(COLUMN_NAME) FROM INFORMATION_SCHEMA.INDEX_COLUMNS
                WHERE UPPER(TABLE_NAME) = 'BLOG_REPORT' AND UPPER(INDEX_NAME) = 'IDX_BLOG_REPORT_TARGET_USER'
                """, String.class)).containsExactly("TARGET_USER_ID");
        assertThat(jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
                WHERE UPPER(TABLE_NAME) = 'BLOG_MODERATION_LOG' AND CONSTRAINT_TYPE = 'FOREIGN KEY'
                """, Integer.class)).as("처리 기록엔 FK 0").isZero();
    }

    /**
     * V109 — 신고함 · 처리 · 관리자 「이 글을 인용한 박스」가 표를 훑지 않게: 열린 신고 수 · 오래된 열린 신고({@code status, created_at}) ·
     * 같은 대상의 열린 신고(글 행 잠금을 쥔 채 도는 resolve — {@code target_type, target_id, status}) · {@code source_post_id}.
     * 엔티티엔 색인 선언이 없어 메인 스위트로는 안 보인다(V107 · V108과 같은 까닭).
     */
    @Test
    @DisplayName("B2b · V109: blog_report (status, created_at) · (status, resolved_at) · (target_type, target_id, status) · quote_box (source_post_id) 색인")
    void v109_blog_report_and_quote_source_indexes() {
        Map<String, List<String>> expected = Map.of(
                "BLOG_REPORT.IDX_BLOG_REPORT_STATUS", List.of("STATUS", "CREATED_AT"),
                "BLOG_REPORT.IDX_BLOG_REPORT_RESOLVED", List.of("STATUS", "RESOLVED_AT"), // 신고함의 최근 처리분(filesort 없이)
                "BLOG_REPORT.IDX_BLOG_REPORT_TARGET", List.of("TARGET_TYPE", "TARGET_ID", "STATUS"),
                "QUOTE_BOX.IDX_QUOTE_BOX_SOURCE_POST", List.of("SOURCE_POST_ID"));
        expected.forEach((key, cols) -> assertThat(jdbcTemplate.queryForList("""
                SELECT UPPER(COLUMN_NAME) FROM INFORMATION_SCHEMA.INDEX_COLUMNS
                WHERE UPPER(TABLE_NAME) = ? AND UPPER(INDEX_NAME) = ? ORDER BY ORDINAL_POSITION
                """, String.class, key.split("[.]")[0], key.split("[.]")[1])).as(key).containsExactlyElementsOf(cols));
    }

    /**
     * V110 — 여백 채팅의 차례 문서(설계 2026-12-13-margin-owl-chat §5.1). 운영 상한은 서버 바이트 검사(65,535 — MySQL TEXT)가
     * 맡고, 열은 그 아래 큰 문서를 담아야 한다. NULL = 옛 쪽지.
     */
    @Test
    @DisplayName("REQ-702 · V110 turns_json이 6만 바이트를 담는다(validate 모드) · 기본값은 NULL")
    void v110_story_turns_json() {
        User author = userRepository.saveAndFlush(userWithHandle("v110-turns@example.com", "v110turns"));
        Long id = storyRepository.saveAndFlush(Story.of(author, "차례 문서 열 검증", null, null)).getId();
        assertThat(jdbcTemplate.queryForObject("SELECT turns_json FROM story WHERE id = ?", String.class, id)).isNull();
        String big = "{\"turns\":[{\"text\":\"" + "a".repeat(60_000) + "\",\"round\":null,\"question\":null}],\"unsent\":\"\"}";

        jdbcTemplate.update("UPDATE story SET turns_json = ? WHERE id = ?", big, id);

        assertThat(jdbcTemplate.queryForObject("SELECT turns_json FROM story WHERE id = ?", String.class, id)).isEqualTo(big);
        jdbcTemplate.update("DELETE FROM story WHERE id = ?", id);
        userRepository.deleteById(author.getId());
    }

    /**
     * V111 — 차례의 이전 글(설계 2026-12-13-margin-owl-chat §18.3) 때문에 {@code turns_json}을 MEDIUMTEXT로 넓힌다. H2(MODE=MySQL)는
     * TEXT · MEDIUMTEXT를 같게 보므로 용량은 여기서 못 잰다(U-511 — MySQL). 잡는 것: V111이 H2에서 돌고 validate 짝이 맞는 것 · 열을
     * 줄이는 실수.
     */
    @Test
    @DisplayName("REQ-757 · V111 뒤 turns_json이 20만 바이트를 담는다(validate 모드)")
    void v111_story_turns_json_mediumtext() {
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM \"flyway_schema_history\" WHERE \"version\" = '111' AND \"success\" = TRUE",
                Integer.class)).as("V111이 돌았다").isEqualTo(1);
        User author = userRepository.saveAndFlush(userWithHandle("v111-turns@example.com", "v111turns"));
        Long id = storyRepository.saveAndFlush(Story.of(author, "이전 글 열 검증", null, null)).getId();
        String big = "{\"turns\":[{\"text\":\"a\",\"round\":null,\"question\":null,\"prev\":[{\"text\":\"" + "가".repeat(66_000)
                + "\",\"n\":0}]}],\"unsent\":\"\"}";
        assertThat(big.getBytes(java.nio.charset.StandardCharsets.UTF_8).length).isGreaterThan(198_000);

        jdbcTemplate.update("UPDATE story SET turns_json = ? WHERE id = ?", big, id);

        assertThat(jdbcTemplate.queryForObject("SELECT turns_json FROM story WHERE id = ?", String.class, id)).isEqualTo(big);
        jdbcTemplate.update("DELETE FROM story WHERE id = ?", id);
        userRepository.deleteById(author.getId());
    }

    // ── 토스 미니앱(V61) — users.toss_user_key 유니크 + api_token·toss_link_code 스키마↔엔티티 일치 ──

    @Test
    void toss_user_key_unique_constraint_is_enforced() {
        // 한 토스 신원이 두 계정에 붙으면 "어느 계정으로 로그인하나"가 모호해진다 — DB가 마지막 방어선.
        User first = userWithHandle("toss-uk-a@example.com", "tossuka");
        first.linkTossUserKey("uk-shared");
        userRepository.saveAndFlush(first);

        User second = userWithHandle("toss-uk-b@example.com", "tossukb");
        second.linkTossUserKey("uk-shared");

        assertThatThrownBy(() -> userRepository.saveAndFlush(second))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    // ── 아이폰 앱 Apple 로그인(V100) — users.apple_sub 유니크 + APPLE · LINK_APPLE 값이 실제 스키마에 담긴다 ──

    @Test
    @DisplayName("PR-A · V100: 한 Apple 신원은 두 계정에 붙지 못한다(uk_users_apple_sub) — 엔티티엔 없어 여기서만 보인다")
    void apple_sub_unique_constraint_is_enforced() {
        User first = userWithHandle("apple-a@example.com", "appleuka");
        first.linkAppleSub("001.shared.sub");
        userRepository.saveAndFlush(first);

        User second = userWithHandle("apple-b@example.com", "appleukb");
        second.linkAppleSub("001.shared.sub");

        assertThatThrownBy(() -> userRepository.saveAndFlush(second))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("PR-A · V100: APPLE 가입 경로와 LINK_APPLE 코드가 Flyway 스키마에 그대로 담겨 돌아온다")
    void apple_provider_and_link_purpose_persist_under_flyway_schema() {
        User apple = userRepository.saveAndFlush(User.ofOAuth("apple-x.1@noreply.booktimer.app", "독자", "Asia/Seoul",
                com.booktimer.user.Role.USER, com.booktimer.user.AuthProvider.APPLE));
        var code = tossLinkCodeRepository.saveAndFlush(com.booktimer.user.TossLinkCode.issue(
                apple, "d".repeat(64), Instant.parse("2026-11-05T00:00:00Z"), com.booktimer.user.TossLinkCode.Purpose.LINK_APPLE));

        assertThat(jdbcTemplate.queryForObject("SELECT auth_provider FROM users WHERE id = ?", String.class, apple.getId()))
                .isEqualTo("APPLE");
        assertThat(jdbcTemplate.queryForObject("SELECT purpose FROM toss_link_code WHERE id = ?", String.class, code.getId()))
                .isEqualTo("LINK_APPLE");
    }

    @Test
    @DisplayName("PR-M · V102: 한 구글·카카오 신원은 두 계정에 붙지 못한다(uk_users_google_sub · uk_users_kakao_sub) — 마이그레이션에만 있다")
    void google_and_kakao_sub_unique_constraints_are_enforced() {
        Long a = userRepository.saveAndFlush(userWithHandle("sub-a@example.com", "subuniqa")).getId();
        Long b = userRepository.saveAndFlush(userWithHandle("sub-b@example.com", "subuniqb")).getId();

        // 양성 대조 — 각자 다른 값은 들어간다(열이 있고 쓰기가 되는 것).
        jdbcTemplate.update("UPDATE users SET google_sub = ?, kakao_sub = ? WHERE id = ?", "g-sub-a", "4001", a);

        assertThatThrownBy(() -> jdbcTemplate.update("UPDATE users SET google_sub = ? WHERE id = ?", "g-sub-a", b))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThatThrownBy(() -> jdbcTemplate.update("UPDATE users SET kakao_sub = ? WHERE id = ?", "4001", b))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(userRepository.pinGoogleSubIfEmpty(b, "g-sub-b")).isEqualTo(1); // 빈 행 고정은 그대로 된다
    }

    @Test
    void api_token_and_link_code_tables_persist_under_flyway_schema() {
        User owner = userRepository.saveAndFlush(userWithHandle("toss-token@example.com", "tosstoken"));
        Instant expiresAt = Instant.parse("2026-11-05T00:00:00Z");

        var token = apiTokenRepository.saveAndFlush(
                com.booktimer.auth.ApiToken.issue(owner, "b".repeat(64), expiresAt));
        // purpose는 기본값이 아닌 WEB_LOGIN으로 넣는다 — V86 컬럼이 "있다"가 아니라 "우리 값을 실제로
        // 담아 돌려준다"를 봐야 default 'LINK_TOSS'로 눌린 경우와 구분된다.
        var code = tossLinkCodeRepository.saveAndFlush(com.booktimer.user.TossLinkCode.issue(
                owner, "c".repeat(64), expiresAt, com.booktimer.user.TossLinkCode.Purpose.WEB_LOGIN));

        assertThat(token.getId()).isNotNull();
        assertThat(code.getId()).isNotNull();
        assertThat(apiTokenRepository.findByTokenHash("b".repeat(64))).isPresent();
        assertThat(tossLinkCodeRepository.findByCodeHash("c".repeat(64)))
                .map(com.booktimer.user.TossLinkCode::getPurpose)
                .contains(com.booktimer.user.TossLinkCode.Purpose.WEB_LOGIN);
    }

    /**
     * V94·V95 — 대화 테이블과 제재 컬럼이 엔티티 매핑과 맞고(validate), 암호문이 varbinary에 실제로 담겨
     * 복호화돼 돌아오는지 본다. 메인 스위트는 Hibernate 생성 스키마라 마이그레이션 SQL 자체는 여기서만 검증된다.
     */
    @Test
    void chat_tables_persist_encrypted_body_under_flyway_schema() {
        User a = userWithHandle("chat-a@example.com", "chatflywaya");
        a.restrictChatUntil(Instant.parse("2026-09-25T00:00:00Z"));
        a = userRepository.saveAndFlush(a);
        User b = userRepository.saveAndFlush(userWithHandle("chat-b@example.com", "chatflywayb"));

        com.booktimer.chat.ChatRoom room = chatRoomRepository.saveAndFlush(com.booktimer.chat.ChatRoom.of(b, a));
        var msg = chatMessageRepository.saveAndFlush(com.booktimer.chat.ChatMessage.of(
                room, a, "플라이웨이 평문", false, Instant.parse("2026-09-18T00:00:00Z")));

        byte[] raw = jdbcTemplate.queryForObject("select body from chat_message where id = ?", byte[].class, msg.getId());
        assertThat(new String(raw, java.nio.charset.StandardCharsets.UTF_8)).doesNotContain("플라이웨이");
        assertThat(chatMessageRepository.findById(msg.getId()).orElseThrow().getBody()).isEqualTo("플라이웨이 평문");
        assertThat(jdbcTemplate.queryForObject(
                "select chat_restricted_until from users where id = ?", java.sql.Timestamp.class, a.getId()))
                .isNotNull();
    }

    @Autowired
    com.booktimer.chat.ChatRoomRepository chatRoomRepository;

    @Autowired
    com.booktimer.chat.ChatMessageRepository chatMessageRepository;

    @Autowired
    com.booktimer.report.ReportRepository reportRepository;

    /**
     * V96 — 신고의 방 참조·상태·법적 보존이 엔티티 매핑과 맞고(validate), 방 쌍 정규화가 <b>DB에서도</b> 막힌다.
     * CHECK는 마이그레이션에만 있어 메인 스위트(Hibernate 스키마)엔 존재하지 않는다 — 여기서만 판정된다.
     */
    @Test
    void v96_report_columns_and_room_pair_order_check() {
        User a = userRepository.saveAndFlush(userWithHandle("v96-a@example.com", "vninesixa"));
        User b = userRepository.saveAndFlush(userWithHandle("v96-b@example.com", "vninesixb"));
        com.booktimer.chat.ChatRoom room = chatRoomRepository.saveAndFlush(com.booktimer.chat.ChatRoom.of(a, b));

        com.booktimer.report.Report r = com.booktimer.report.Report.of(a, b, com.booktimer.report.ReportReason.SPAM, null);
        r.attachChatRoom(room.getId(), 0L);
        r.resolve("WARN");
        r.setLegalHold(true);
        long id = reportRepository.saveAndFlush(r).getId();
        var back = reportRepository.findById(id).orElseThrow();
        assertThat(back.getChatRoomId()).isEqualTo(room.getId());
        assertThat(back.getStatus()).isEqualTo(com.booktimer.report.ReportStatus.RESOLVED);
        assertThat(back.isLegalHold()).isTrue();
        assertThat(back.getChatLastMessageId()).isZero(); // 대본을 자르는 신고 시점(V96 chat_last_message_id)

        // 기존 신고 행은 OPEN으로 시작한다(컬럼 기본값) — 배너가 옛 신고를 미처리로 센다.
        assertThat(jdbcTemplate.queryForObject(
                "select column_default from information_schema.columns where upper(table_name)='REPORT' and upper(column_name)='STATUS'",
                String.class)).contains("OPEN");

        assertThatThrownBy(() -> jdbcTemplate.update("""
                insert into chat_room (user_a_id, user_b_id, status, created_at, updated_at)
                values (?, ?, 'OPEN', current_timestamp, current_timestamp)
                """, b.getId(), a.getId()))
                .as("a < b 정규화가 깨진 행은 DB가 거부한다")
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Autowired
    com.booktimer.chat.ChatRetentionService chatRetentionService;

    /**
     * 보존 삭제의 순서(신고 참조 해제 → 메시지 → 방)는 <b>V96 FK({@code report → chat_room})가 실제로 있는 스키마</b>에서만
     * 판정된다. 메인 스위트는 Hibernate가 {@code Report.chatRoomId}(평범한 Long)로 스키마를 만들어 그 FK가 없다 —
     * 거기선 참조 해제가 방 삭제보다 늦게 flush돼도 초록이다(리뷰 #1169 중요 1: 메시지 삭제의
     * {@code flushAutomatically}를 지워도 메인 스위트는 통과했다).
     */
    @Test
    void chat_retention_deletes_room_referenced_by_resolved_report_under_v96_fk() {
        User a = userRepository.saveAndFlush(userWithHandle("keep-a@example.com", "keepfkaa"));
        User b = userRepository.saveAndFlush(userWithHandle("keep-b@example.com", "keepfkbb"));
        com.booktimer.chat.ChatRoom room = com.booktimer.chat.ChatRoom.of(a, b);
        Instant closedAt = Instant.parse("2026-01-01T00:00:00Z");
        room.close(closedAt);
        room = chatRoomRepository.saveAndFlush(room);
        var msg = chatMessageRepository.saveAndFlush(
                com.booktimer.chat.ChatMessage.of(room, a, "보존 끝난 대화", false, closedAt.minusSeconds(60)));
        com.booktimer.report.Report r = com.booktimer.report.Report.of(b, a, com.booktimer.report.ReportReason.SPAM, null);
        r.attachChatRoom(room.getId(), msg.getId());
        r.resolve("WARN");
        long reportId = reportRepository.saveAndFlush(r).getId();
        long roomId = room.getId();

        int deleted = chatRetentionService.purgeExpiredClosedRooms(closedAt.plus(java.time.Duration.ofDays(31)));

        assertThat(deleted).isEqualTo(1);
        assertThat(chatRoomRepository.findById(roomId)).isEmpty();
        assertThat(reportRepository.findById(reportId).orElseThrow().getChatRoomId()).isNull();
    }

    private static User userWithHandle(String email, String handle) {
        User u = User.of(email, "hash", "닉", "Asia/Seoul", Role.USER);
        u.assignLoginId(handle);
        return u;
    }

    @Test
    void onboarded_user_with_login_id_is_allowed() {
        // 정상 정식 계정 — login_id 보유 + 온보딩 완료.
        User u = User.of("onboarded-ok@example.com", "hash", "닉", "Asia/Seoul", Role.USER);
        u.assignLoginId("realhandle");
        u.completeOnboarding();

        User saved = userRepository.saveAndFlush(u);

        assertThat(saved.getId()).isNotNull();
        assertThat(saved.getLoginId()).isEqualTo("realhandle");
        assertThat(saved.isOnboarded()).isTrue();
    }

    /**
     * {@code AccountService.purge()}가 정리하는 테이블 목록 — users를 FK 참조하는 <b>모든</b> 테이블이어야 한다.
     *
     * <p>순서는 purge()의 삭제 순서와 무관하다(여기선 집합만 본다). 항목을 늘릴 땐 purge()에도 같이 넣어야 한다.
     */
    private static final Set<String> TABLES_PURGE_CLEARS = Set.of(
            "API_TOKEN", "BLOCK", "BOOK", "EMAIL_TOKEN", "FEEDBACK", "FOLLOW",
            "READING_GOAL_CHANGE", "READING_GOAL_WAIVER", "READING_PERSONALITY", "READING_SESSION",
            "READING_TIMER", "REPORT", "STORY", "STORY_LIKE", "STUDY_AI_USAGE", "STUDY_BOOK",
            "STUDY_DAILY_CHECK", "STUDY_NOTE", "STUDY_NOTE_IMAGE", "STUDY_PLAN_ITEM", "STUDY_RECALL", "STUDY_SESSION",
            "TOSS_LINK_CODE", "CHAT_ROOM", "CHAT_MESSAGE", "WRITING_DRAFT", "BLOG_POST", "BLOG_COMMENT", "BLOG_REPORT",
            "CIRCLE", "CIRCLE_MEMBER");

    /**
     * <b>users를 FK 참조하는 테이블 집합 == purge()가 지우는 집합</b>을 못 박는다.
     *
     * <p>왜 여기(마이그레이션 테스트)인가: 메인 스위트는 Hibernate가 <b>엔티티 매핑에서</b> 스키마를 만들어서
     * <b>JPA에 매핑되지 않은 테이블은 아예 존재하지 않는다</b>. 그런데 이 결함이 생긴 경로가 정확히 그것이었다 —
     * {@code garden_placement}·{@code garden_decoration_placement}·{@code push_subscriptions}는 Flyway에만
     * 있고 자바 코드가 한 번도 참조하지 않는 테이블인데, FK({@code NO ACTION})만 살아서 <b>탈퇴를 막고
     * 있었다</b>(운영 실측 2026-08-15: 27명 중 2명이 탈퇴 불가). 실제 마이그레이션 스키마를 보는 이 테스트만이
     * 그 부류를 잡는다.
     *
     * <p>그래서 이 단언은 <b>양방향</b>이다: FK가 새로 생겼는데 purge()에 없으면(=탈퇴가 깨진다) 실패하고,
     * 반대로 목록에만 있고 스키마에 없으면(=죽은 항목) 그것도 실패한다.
     */
    @Test
    void everyTableWithForeignKeyToUsersIsClearedByPurge() {
        Set<String> referencing = new HashSet<>(jdbcTemplate.queryForList("""
                SELECT DISTINCT fk.TABLE_NAME
                FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS rc
                JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE fk
                  ON fk.CONSTRAINT_NAME = rc.CONSTRAINT_NAME
                 AND fk.CONSTRAINT_SCHEMA = rc.CONSTRAINT_SCHEMA
                JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE pk
                  ON pk.CONSTRAINT_NAME = rc.UNIQUE_CONSTRAINT_NAME
                 AND pk.CONSTRAINT_SCHEMA = rc.UNIQUE_CONSTRAINT_SCHEMA
                WHERE UPPER(pk.TABLE_NAME) = 'USERS'
                """, String.class)).stream().map(t -> t.toUpperCase(Locale.ROOT))
                .collect(Collectors.toCollection(HashSet::new));

        assertThat(referencing)
                .as("users를 FK 참조하는 테이블은 전부 AccountService.purge()가 지워야 한다 "
                        + "(빠지면 그 자식을 가진 사용자의 탈퇴가 FK 위반으로 실패한다)")
                .containsExactlyInAnyOrderElementsOf(TABLES_PURGE_CLEARS);
    }

    /**
     * 서재 캐릭터 기능(V45·V52·V54)이 <b>스키마에서</b> 사라졌음을 못 박는다 — V88의 계측기다.
     *
     * <p>엔티티·코드는 PR-1에서 이미 걷혔지만 {@code ddl-auto=validate}는 <b>여분의 테이블·컬럼을
     * 통과시킨다</b>(매핑된 것이 DB에 있는가만 본다). 그래서 drop이 실제로 실행됐는지는 이 테스트처럼
     * INFORMATION_SCHEMA를 직접 보는 단언만이 판정할 수 있다.
     */
    @Test
    void libraryCharacterSchemaIsDropped() {
        Set<String> tables = new HashSet<>(jdbcTemplate.queryForList(
                "SELECT UPPER(TABLE_NAME) FROM INFORMATION_SCHEMA.TABLES", String.class));

        assertThat(tables)
                .as("V88이 서재 캐릭터 테이블을 drop 했어야 한다")
                .doesNotContain("AUTHOR_AFFECTION", "AUTHOR_CHARACTER");

        Integer profileCharacterCodeColumns = jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                WHERE UPPER(TABLE_NAME) = 'USERS' AND UPPER(COLUMN_NAME) = 'PROFILE_CHARACTER_CODE'
                """, Integer.class);

        assertThat(profileCharacterCodeColumns)
                .as("V88이 users.profile_character_code 컬럼을 drop 했어야 한다")
                .isZero();
    }

    /**
     * 공부 하루 목표 컬럼(V79)이 <b>스키마에서</b> 사라졌음을 못 박는다 — V92의 계측기다.
     *
     * <p>위 V88과 같은 이유로 필요하다: 엔티티 필드는 이미 걷혔고 컬럼이 {@code DEFAULT 0}이라, V92가
     * 빠져도 {@code validate}와 INSERT가 전부 통과한다(2026-09-14 V92를 치운 채 이 클래스 22건 초록 실측).
     */
    @Test
    void studyDailyGoalColumnIsDropped() {
        Integer columns = jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                WHERE UPPER(TABLE_NAME) = 'USERS' AND UPPER(COLUMN_NAME) = 'STUDY_DAILY_GOAL_SECONDS'
                """, Integer.class);

        assertThat(columns)
                .as("V92가 users.study_daily_goal_seconds 컬럼을 drop 했어야 한다")
                .isZero();
    }

    // ── 옛 핸들 영구 예약 (V69 uk_users_previous_login_id) ──
    // 이 두 테스트가 여기 있는 이유: 메인 스위트는 Hibernate가 스키마를 만들어 이 UNIQUE가 아예 없다
    // (login_id의 uk_users_login_id와 마찬가지로 엔티티 매핑에 선언하지 않는다 — DB가 단일 출처).
    // 슬라이스(@DataJpaTest)에 두면 제약이 없어 영영 초록이 안 되거나 공허해진다.

    @Test
    void previous_login_id_unique_constraint_is_enforced() {
        // 서비스의 사전 중복 검사를 우회해 DB 최종 방어선만 본다(경합 시 늦은 커밋이 여기서 막혀야 한다).
        User first = userWithHandle("prev-first@example.com", "sharedold");
        first.changeLoginId("prevfirstnew");
        userRepository.saveAndFlush(first);

        // 이제 sharedold는 비어 보이지만 예약돼 있다 — 남이 집어 다시 버리면 예약이 겹친다.
        User second = userWithHandle("prev-second@example.com", "sharedold");
        second.changeLoginId("prevsecondnew");

        assertThatThrownBy(() -> userRepository.saveAndFlush(second))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    /**
     * V97 — 기존 사용자는 독서 알림이 꺼진 채(OFF · 20시)로 시작한다. 컬럼 DEFAULT는 마이그레이션에만 있어
     * (메인 스위트는 엔티티 필드 초기값으로 스키마를 만든다) 여기서만 판정된다 — DEFAULT가 켬이면 동의 없이 켜진 사람이 생긴다.
     */
    @Test
    void v97_reading_reminder_defaults_keep_existing_users_off() {
        String kind = jdbcTemplate.queryForObject(
                "select column_default from information_schema.columns where upper(table_name)='USERS' and upper(column_name)='READING_REMINDER_KIND'",
                String.class);
        String hour = jdbcTemplate.queryForObject(
                "select column_default from information_schema.columns where upper(table_name)='USERS' and upper(column_name)='READING_REMINDER_HOUR'",
                String.class);

        assertThat(kind.replace("'", "").trim()).isEqualTo("OFF");
        assertThat(hour.replace("'", "").trim()).isEqualTo("20");
    }

    @Test
    void onboarded_user_can_change_login_id() {
        // 아이디 변경은 login_id를 null로 만들지 않으므로 V15 CHECK(onboarded ⟹ login_id IS NOT NULL)를
        // 위반할 수 없다 — 정식 계정(온보딩 완료)에서 실제로 한 번 못 박는다.
        User u = userWithHandle("change-onboarded@example.com", "beforehandle");
        u.completeOnboarding();
        userRepository.saveAndFlush(u);

        u.changeLoginId("afterhandle");
        User saved = userRepository.saveAndFlush(u);

        assertThat(saved.getLoginId()).isEqualTo("afterhandle");
        assertThat(saved.getPreviousLoginId()).isEqualTo("beforehandle");
        assertThat(saved.isOnboarded()).isTrue();
    }

    @Test
    void unchanged_accounts_keep_null_previous_login_id() {
        // 미변경 계정은 previous_login_id가 NULL이다 — nullable+unique라 NULL은 여럿 허용된다
        // (전원 NULL이어도 무충돌). 두 계정을 나란히 저장해 그 사실을 못 박는다(null-state 경계).
        User a = userRepository.saveAndFlush(userWithHandle("nullprev-a@example.com", "nullpreva"));
        User b = userRepository.saveAndFlush(userWithHandle("nullprev-b@example.com", "nullprevb"));

        assertThat(a.getPreviousLoginId()).isNull();
        assertThat(b.getPreviousLoginId()).isNull();
    }

    // ── V98 운영 users 수렴 (T-263) ──

    @Test
    @DisplayName("REQ-01 · V98이 웹 푸시 시절 죽은 users 열 5개를 지운다")
    void v98_dropsDeadPushColumns() {
        Integer columns = jdbcTemplate.queryForObject("""
                SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
                WHERE UPPER(TABLE_NAME) = 'USERS' AND UPPER(COLUMN_NAME) IN (
                  'MARKETING_PUSH_CONSENT', 'MARKETING_PUSH_CONSENT_AT', 'MARKETING_PUSH_NUDGE_SENT_AT',
                  'DAILY_REMINDER_ENABLED', 'LAST_REMINDER_SENT_AT')
                """, Integer.class);
        assertThat(columns)
                .as("V98이 users의 웹 푸시 열 5개를 drop 했어야 한다(validate는 남는 열을 못 잡는다)")
                .isZero();
    }

    @Test
    @DisplayName("REQ-02 · 운영처럼 role이 네이티브 ENUM인 users도 V98 뒤엔 varchar(20) NOT NULL이고 값이 남는다")
    void v98_convergesProductionNativeEnumRoleToVarchar() throws Exception {
        // 실행마다 새 DB — DB_CLOSE_DELAY=-1이라 이름을 재사용하면 같은 JVM의 재실행이 이전 실행의 DB(이미 V98 적용·같은
        // 이메일 행)를 집어 INSERT가 UNIQUE(uk_users_email) 위반으로 깨진다(@RepeatedTest(3) + 고정 이름 실측: 2·3회차 실패)
        String url = "jdbc:h2:mem:v98_role_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1";
        Flyway.configure().dataSource(url, "sa", "").target("97").load().migrate();
        try (Connection c = DriverManager.getConnection(url, "sa", ""); Statement st = c.createStatement()) {
            st.executeUpdate("""
                    insert into users (email, nickname, timezone, role, created_at, updated_at)
                    values ('v98-admin@example.com', 'v98', 'Asia/Seoul', 'ADMIN', current_timestamp, current_timestamp)""");
            // 운영 상태 재현 — ddl-auto 시절 Hibernate가 만든 네이티브 ENUM(2026-10-12 실측, T-263)
            st.executeUpdate("alter table users modify role enum('ADMIN','USER') not null");
        }

        Flyway.configure().dataSource(url, "sa", "").load().migrate(); // V98~

        try (Connection c = DriverManager.getConnection(url, "sa", ""); Statement st = c.createStatement()) {
            try (ResultSet col = st.executeQuery("""
                    select data_type, character_maximum_length, is_nullable from information_schema.columns
                    where upper(table_name) = 'USERS' and upper(column_name) = 'ROLE'""")) {
                assertThat(col.next()).isTrue();
                assertThat(col.getString(1)).as("운영 ENUM이 varchar로 수렴해야 한다").isEqualTo("CHARACTER VARYING");
                assertThat(col.getLong(2)).isEqualTo(20L);
                assertThat(col.getString(3)).isEqualTo("NO");
            }
            try (ResultSet row = st.executeQuery("select role from users where email = 'v98-admin@example.com'")) {
                assertThat(row.next()).isTrue();
                assertThat(row.getString(1)).as("수렴이 값을 잃으면 안 된다").isEqualTo("ADMIN");
            }
        }
    }

    @Test
    @DisplayName("REQ-03 · V1 이후 마이그레이션은 운영에 없는 V1 제약 이름을 참조하지 않는다")
    void laterMigrationsDoNotReferenceV1OnlyConstraintNames() throws Exception {
        // 운영의 V1 세 테이블은 ddl-auto가 만들어 이 이름들 대신 Hibernate 해시 이름이 있다(T-263).
        // 이름으로 다루면 H2·새 DB에선 통과하고 운영에서만 Flyway가 실패해 배포가 막힌다 — information_schema로 찾아 쓴다.
        List<String> v1OnlyNames = List.of("fk_reading_timer_user", "uk_reading_timer_user", "fk_reading_session_user");
        List<String> violations = new ArrayList<>();
        // classpath*: — classpath:는 db/migration이 든 첫 루트 하나만 훑어, 테스트 루트에 그 폴더가 생기면 main이 빠진다
        Resource[] scanned = new PathMatchingResourcePatternResolver().getResources("classpath*:db/migration/V*.sql");
        // 자바 마이그레이션(V105 — SQL로 줄바꿈을 두 DB에 같게 못 쓴다)은 SQL 파일이 아니라 스캔에 없다 — SQL 수끼리 맞댄다
        long sqlMigrations = java.util.Arrays.stream(flyway.info().all()).filter(i -> i.getScript().endsWith(".sql")).count();
        assertThat(scanned).as("스캔이 비거나 모자라면 가드가 공허하다").hasSize((int) sqlMigrations)
                .hasSizeLessThan(flyway.info().all().length); // 양성 대조 — 자바 마이그레이션이 실제로 있어 위 필터가 뭔가를 거른다
        for (Resource r : scanned) {
            String file = r.getFilename();
            if (file.startsWith("V1__")) {
                continue; // 그 이름을 만드는 쪽(새 DB 전용)
            }
            String sql = r.getContentAsString(StandardCharsets.UTF_8).lines()
                    .filter(line -> !line.strip().startsWith("--")) // 주석의 언급은 허용
                    .collect(Collectors.joining("\n"))
                    .toLowerCase(Locale.ROOT);
            v1OnlyNames.stream().filter(sql::contains).forEach(n -> violations.add(file + " → " + n));
        }
        assertThat(violations).as("V1 제약은 환경마다 이름이 다르다(T-263)").isEmpty();
    }
}
