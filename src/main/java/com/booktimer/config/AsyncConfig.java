package com.booktimer.config;

import org.slf4j.MDC;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableAsync;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;

import java.util.concurrent.Executor;

/**
 * 비동기 실행 설정 — {@link EnableAsync}로 {@code @Async} 메서드를 활성화한다.
 *
 * <p>이메일 발송({@link com.booktimer.email.EmailDispatcher})을 요청 스레드 밖으로 빼기 위한 전용 풀을 둔다.
 * 기본 {@code SimpleAsyncTaskExecutor}(요청마다 새 스레드 무한 생성)를 쓰지 않고 <b>크기를 제한한 풀</b>을 둬,
 * 발송 폭주 시에도 스레드가 무제한으로 늘지 않게 한다(작은 서비스 규모에 맞춘 보수적 값).
 * 메일 스레드 줄도 호출한 요청의 요청 ID를 싣는다(REQ-613) — MDC는 {@code requestId} 한 키만 잇는다.
 */
@Configuration
@EnableAsync
public class AsyncConfig {

    private static final String REQUEST_ID = "requestId"; // RequestIdFilter.MDC_KEY와 같은 키

    /** 호출한 요청의 requestId 한 키만 메일 스레드로 잇는다(REQ-613 · 다른 MDC 키는 넘기지 않는다) — 끝나면 지워 같은 스레드의 다음 작업에 새지 않게. */
    static Runnable withCallerRequestId(Runnable task) {
        String id = MDC.get(REQUEST_ID);
        return () -> {
            if (id == null) MDC.remove(REQUEST_ID); else MDC.put(REQUEST_ID, id);
            try {
                task.run();
            } finally {
                MDC.remove(REQUEST_ID);
            }
        };
    }

    @Bean(name = "emailTaskExecutor")
    public Executor emailTaskExecutor() {
        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(2);
        executor.setMaxPoolSize(5);
        executor.setQueueCapacity(100);
        executor.setThreadNamePrefix("email-");
        executor.setTaskDecorator(AsyncConfig::withCallerRequestId); // Spring 7은 execute 때마다 이 값을 읽어 initialize() 앞뒤와 무관하다(돌연변이 M2 실측)
        executor.initialize();
        return executor;
    }
}
