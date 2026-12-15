package com.booktimer.web;

import com.booktimer.circle.Circle;
import com.booktimer.circle.CircleMember;
import com.booktimer.circle.CircleMemberRepository;
import com.booktimer.circle.CircleRepository;
import com.booktimer.user.Role;
import com.booktimer.user.User;
import com.booktimer.user.UserRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.flash;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.redirectedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 관리자 모임 화면(설계 2026-12-15-in-app-moim §7.5 · REQ-10) — ADMIN만 · CSRF · 사람은 사용자 번호(id)로 가리킨다. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class AdminCircleControllerTest {

    @Autowired MockMvc mvc;
    @Autowired UserRepository userRepository;
    @Autowired CircleRepository circleRepository;
    @Autowired CircleMemberRepository memberRepository;
    @Autowired EntityManager em;

    private User person(String loginId) {
        User u = User.of(loginId + "@booktimer.com", "$2a$10$x", "닉_" + loginId, "Asia/Seoul", Role.USER);
        u.assignLoginId(loginId);
        return userRepository.saveAndFlush(u);
    }

    private MockHttpServletRequestBuilder createReq(long hostId) {
        return post("/admin/circles").param("name", "1기").param("intro", "함께 읽고 쓴다").param("startsOn", "2027-01-11")
                .param("endsOn", "2027-02-07").param("joinUntil", "2027-01-10").param("seats", "10")
                .param("productId", "com.goospel.test.moim.c1").param("hostUserId", String.valueOf(hostId));
    }

    private void flushClear() {
        em.flush();
        em.clear();
    }

    @Test
    @DisplayName("REQ-10 · 관리자 아닌 사람은 모임 만들기 · 회원 넣기가 403 · 진행자는 입력한 번호이고 회원 줄도 받는다 · 넣기 · 빼기는 번호로 · 진행자는 못 뺀다")
    void adminCircles() throws Exception {
        User host = person("acchost");
        User a = person("accmema");
        User s = person("accmems");

        mvc.perform(get("/admin/circles").with(user("u@booktimer.com"))).andExpect(status().isForbidden());
        mvc.perform(createReq(host.getId()).with(user("u@booktimer.com")).with(csrf())).andExpect(status().isForbidden());
        mvc.perform(post("/admin/circles/1/members").param("userId", String.valueOf(a.getId())).with(user("u@booktimer.com")).with(csrf()))
                .andExpect(status().isForbidden());
        mvc.perform(createReq(host.getId()).with(user("boss").roles("ADMIN"))).andExpect(status().isForbidden()); // CSRF 없음
        flushClear();
        assertThat(circleRepository.findAll()).isEmpty();

        mvc.perform(createReq(99_999_999L).with(user("boss").roles("ADMIN")).with(csrf()))
                .andExpect(status().is3xxRedirection()).andExpect(redirectedUrl("/admin/circles")).andExpect(flash().attributeExists("error"));
        flushClear();
        assertThat(circleRepository.findAll()).as("없는 진행자 번호면 모임을 만들지 않는다").isEmpty();

        mvc.perform(createReq(host.getId()).with(user("boss").roles("ADMIN")).with(csrf()))
                .andExpect(status().is3xxRedirection()).andExpect(redirectedUrl("/admin/circles"));
        flushClear();
        List<Circle> circles = circleRepository.findAll();
        assertThat(circles).hasSize(1);
        Circle c = circles.get(0);
        assertThat(c.getHostId()).isEqualTo(host.getId());
        assertThat(c.getProductId()).isEqualTo("com.goospel.test.moim.c1");
        CircleMember hostRow = memberRepository.findByCircleIdAndUserId(c.getId(), host.getId()).orElseThrow();
        assertThat(hostRow.getSource()).isEqualTo(CircleMember.Source.GRANT);
        assertThat(hostRow.isSandbox()).isFalse();

        mvc.perform(post("/admin/circles/" + c.getId() + "/members").param("userId", String.valueOf(a.getId()))
                .with(user("boss").roles("ADMIN")).with(csrf())).andExpect(redirectedUrl("/admin/circles"));
        mvc.perform(post("/admin/circles/" + c.getId() + "/members").param("userId", String.valueOf(s.getId())).param("sandbox", "true")
                .with(user("boss").roles("ADMIN")).with(csrf())).andExpect(redirectedUrl("/admin/circles"));
        flushClear();
        assertThat(memberRepository.findByCircleIdAndUserId(c.getId(), a.getId()).orElseThrow().isSandbox()).isFalse();
        assertThat(memberRepository.findByCircleIdAndUserId(c.getId(), s.getId()).orElseThrow().isSandbox()).isTrue();

        mvc.perform(get("/admin/circles").with(user("boss").roles("ADMIN"))).andExpect(status().isOk())
                .andExpect(content().string(containsString("#" + host.getId())))
                .andExpect(content().string(containsString("#" + s.getId())));

        mvc.perform(post("/admin/circles/" + c.getId() + "/members/" + a.getId() + "/remove")
                .with(user("boss").roles("ADMIN")).with(csrf())).andExpect(redirectedUrl("/admin/circles"));
        mvc.perform(post("/admin/circles/" + c.getId() + "/members/" + host.getId() + "/remove")
                        .with(user("boss").roles("ADMIN")).with(csrf()))
                .andExpect(redirectedUrl("/admin/circles")).andExpect(flash().attributeExists("error"));
        flushClear();
        assertThat(memberRepository.findByCircleIdAndUserId(c.getId(), a.getId())).isEmpty();
        assertThat(memberRepository.findByCircleIdAndUserId(c.getId(), host.getId())).as("진행자는 못 뺀다").isPresent();
    }
}
