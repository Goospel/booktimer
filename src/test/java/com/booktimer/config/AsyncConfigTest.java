package com.booktimer.config;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

class AsyncConfigTest {

    @Test
    @DisplayName("REQ-613 · 빈 메서드가 만든 메일 실행기는 호출한 요청의 요청 ID만 잇고(다른 MDC 키는 안 넘긴다), 작업 뒤 비워 같은 스레드의 다음 작업에 새지 않는다")
    void emailExecutorCarriesCallerRequestId() throws Exception {
        ThreadPoolTaskExecutor executor = (ThreadPoolTaskExecutor) new AsyncConfig().emailTaskExecutor();
        executor.setCorePoolSize(1); // 두 작업을 같은 스레드에 — core 2면 둘째가 새 스레드라 「새지 않는다」가 공허해진다
        try {
            MDC.put("requestId", "abcdef0123456789");
            MDC.put("otherKey", "SECRET-OTHER"); // 음성 대조 — 요청 ID 말고는 메일 스레드로 넘어가지 않는다(§16 PV-6)
            String[] first = executor.submit(() -> new String[] {MDC.get("requestId"), MDC.get("otherKey")})
                    .get(5, TimeUnit.SECONDS);
            MDC.remove("requestId");
            MDC.remove("otherKey");
            String second = executor.submit(() -> MDC.get("requestId")).get(5, TimeUnit.SECONDS);
            assertThat(first[0]).as("호출한 요청의 ID").isEqualTo("abcdef0123456789");
            assertThat(first[1]).as("요청 ID 말고 다른 키는 넘기지 않는다").isNull();
            assertThat(second).as("앞 작업의 ID가 새지 않는다").isNull();
        } finally {
            MDC.remove("requestId");
            MDC.remove("otherKey");
            executor.shutdown();
        }
    }
}
