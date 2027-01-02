package org.courseplatform.assistant.application;

import java.time.Duration;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.courseplatform.assignment.api.AssignmentContextPort.Prompt;
import org.courseplatform.platform.web.ApiException;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

@Component
public class TutorCalls implements DisposableBean {
    private static final int MAX_CONCURRENT = 2;
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(
        MAX_CONCURRENT, MAX_CONCURRENT, 0, TimeUnit.SECONDS, new SynchronousQueue<>(),
        Thread.ofPlatform().daemon().name("assignment-tutor-", 1).factory());
    private final AssignmentTutor tutor;
    private final Duration timeout;

    @Autowired
    public TutorCalls(ObjectProvider<AssignmentTutor> tutor) {
        this(tutor.getIfAvailable(), Duration.ofSeconds(60));
    }

    TutorCalls(AssignmentTutor tutor, Duration timeout) {
        this.tutor = tutor;
        this.timeout = timeout;
    }

    boolean configured() {
        return tutor != null;
    }

    String explain(Prompt prompt) {
        if (!configured()) throw unavailable();
        Future<String> call;
        try {
            call = workers.submit(() -> tutor.explain(prompt));
        } catch (RejectedExecutionException failure) {
            throw unavailable();
        }
        try {
            return call.get(timeout.toNanos(), TimeUnit.NANOSECONDS);
        } catch (InterruptedException failure) {
            call.cancel(true);
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (TimeoutException failure) {
            // An adapter that ignores interruption still occupies its worker until it returns.
            call.cancel(true);
            throw unavailable();
        } catch (ExecutionException failure) {
            throw unavailable();
        }
    }

    static ApiException unavailable() {
        return new ApiException(503, "TUTOR_UNAVAILABLE", "辅导暂时不可用，作业仍可提交");
    }

    @Override
    public void destroy() {
        workers.shutdownNow();
    }
}
