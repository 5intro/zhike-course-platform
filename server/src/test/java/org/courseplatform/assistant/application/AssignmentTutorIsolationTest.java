package org.courseplatform.assistant.application;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.courseplatform.assignment.api.SubmissionScenario;
import org.courseplatform.assistant.infrastructure.AnalysisMapper;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import static org.courseplatform.assignment.api.SubmissionScenario.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AssignmentTutorIsolationTest {
    @Test void hungTutorsSaturateAndTimeOutWhileSubmissionStillReachesItsInsert() throws Exception {
        var entered = new CountDownLatch(2);
        var interrupted = new CountDownLatch(2);
        var finished = new CountDownLatch(2);
        var release = new Semaphore(0);
        var pool = new TutorCalls(prompt -> {
            entered.countDown();
            try {
                release.acquire();
            } catch (InterruptedException expected) {
                interrupted.countDown();
                release.acquireUninterruptibly();
            } finally {
                finished.countDown();
            }
            return "超时后返回的合成辅导";
        }, Duration.ofSeconds(2));
        var requests = Executors.newFixedThreadPool(3);
        var scenario = new SubmissionScenario();
        var mapper = mock(AnalysisMapper.class);
        var context = scenario.context();
        var analysis = new AssignmentAnalysis(context, mapper, new AnalysisAnswers(context, mapper), pool);

        authenticate();
        try {
            var first = requests.submit(() -> generateFailure(analysis));
            var second = requests.submit(() -> generateFailure(analysis));
            assertTrue(entered.await(1, TimeUnit.SECONDS), "两次辅导均已占用专用工作线程");

            var excess = requests.submit(() -> generateFailure(analysis));
            assertUnavailable(excess.get(1, TimeUnit.SECONDS));
            assertFalse(first.isDone(), "第三次请求在前两次超时前退让");
            assertFalse(second.isDone(), "第三次请求在前两次超时前退让");

            scenario.submitAndVerifyInsert();
            assertEquals(2, finished.getCount(), "作业写路径完成时，两个辅导适配器仍挂起");
            assertUnavailable(first.get(3, TimeUnit.SECONDS));
            assertUnavailable(second.get(3, TimeUnit.SECONDS));
            assertTrue(interrupted.await(1, TimeUnit.SECONDS), "请求超时会发出取消");
            assertUnavailable(requests.submit(() -> generateFailure(analysis)).get(1, TimeUnit.SECONDS));
            verify(mapper, never()).save(anyLong(), anyLong(), anyInt(), anyString());
        } finally {
            release.release(2);
            requests.shutdownNow();
            pool.destroy();
            SecurityContextHolder.clearContext();
            assertTrue(requests.awaitTermination(3, TimeUnit.SECONDS));
        }
        assertTrue(finished.await(1, TimeUnit.SECONDS));
        verify(mapper, never()).save(anyLong(), anyLong(), anyInt(), anyString());
    }

    private static ApiException generateFailure(AssignmentAnalysis analysis) {
        authenticate();
        try {
            return assertThrows(ApiException.class, () -> analysis.generate(COURSE, ASSIGNMENT, VERSION));
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    private static void assertUnavailable(ApiException failure) {
        assertEquals(503, failure.status);
        assertEquals("TUTOR_UNAVAILABLE", failure.code);
    }

    private static void authenticate() {
        CurrentUser.Principal student = new CurrentUser.Principal() {
            public long id() { return STUDENT; }
            public String role() { return "STUDENT"; }
        };
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(student, null, List.of()));
    }
}
