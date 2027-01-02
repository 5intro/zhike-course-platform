package org.courseplatform.assistant.application;

import java.util.List;
import java.time.Duration;
import java.util.ArrayList;
import java.util.concurrent.CompletionException;
import java.util.concurrent.TimeoutException;
import org.courseplatform.assignment.api.AssignmentContextPort;
import org.courseplatform.assignment.api.AssignmentContextPort.LearnerContext;
import org.courseplatform.assignment.api.AssignmentContextPort.Prompt;
import org.courseplatform.assistant.infrastructure.AnalysisMapper;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AssignmentAnalysisTest {
    private final AssignmentContextPort assignments = mock(AssignmentContextPort.class);
    private final List<TutorCalls> calls = new ArrayList<>();
    private final AnalysisMapper data = mock(AnalysisMapper.class);
    private static final Prompt PUBLIC_PROMPT = new Prompt(3, "合成公开标题", "合成公开要求");

    @BeforeEach void setUp() {
        student(42);
        when(assignments.learnerContext(2, 5, 3)).thenReturn(new LearnerContext(PUBLIC_PROMPT, true));
    }

    @AfterEach void clear() {
        calls.forEach(TutorCalls::destroy);
        SecurityContextHolder.clearContext();
    }

    @Test void missingProductionAdapterDoesNotGenerateSyntheticAdvice() {
        var service = service(null);
        assertEquals("UNAVAILABLE", service.read(2, 5, 3).status());
        assertEquals("TUTOR_UNAVAILABLE", assertThrows(ApiException.class, () -> service.generate(2, 5, 3)).code);
        verify(data, never()).save(anyLong(), anyLong(), anyInt(), anyString());
    }

    @Test void foreignAssignmentIsRejectedBeforeHistoryAccessOrProviderInvocation() {
        var tutor = mock(AssignmentTutor.class);
        var service = service(tutor);
        when(assignments.learnerContext(99, 5, 3)).thenThrow(ApiException.missing());
        assertEquals(404, assertThrows(ApiException.class, () -> service.read(99, 5, 3)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> service.generate(99, 5, 3)).status);
        verifyNoInteractions(data, tutor);
    }

    @Test void historyIsScopedToSessionOwnerAndExactVersion() {
        var tutor = mock(AssignmentTutor.class);
        var service = service(tutor);
        when(data.find(5, 42, 3)).thenReturn("甲的辅导");
        when(assignments.learnerContext(2, 5, 4)).thenReturn(new LearnerContext(new Prompt(4, "合成修订", "合成公开要求"), true));
        assertEquals("甲的辅导", service.read(2, 5, 3).answer());
        assertNull(service.read(2, 5, 4).answer());
        student(43);
        assertNull(service.read(2, 5, 3).answer());
        verify(data).find(5, 43, 3);
        verifyNoInteractions(tutor);
    }

    @Test void timeoutRateLimitAndInterruptedOutputDoNotStoreAnswersOrRetryAutomatically() {
        var tutor = mock(AssignmentTutor.class);
        when(tutor.explain(PUBLIC_PROMPT)).thenThrow(new CompletionException(new TimeoutException("合成超时")))
            .thenThrow(new ApiException(429, "SYNTHETIC_RATE_LIMIT", "合成限流"))
            .thenThrow(new IllegalStateException("模拟断流"));
        for (int attempt = 1; attempt <= 3; attempt++) {
            var failure = assertThrows(ApiException.class, () -> service(tutor).generate(2, 5, 3));
            assertEquals(503, failure.status);
            assertEquals("TUTOR_UNAVAILABLE", failure.code);
            verify(tutor, times(attempt)).explain(PUBLIC_PROMPT);
        }
        verify(data, never()).save(anyLong(), anyLong(), anyInt(), anyString());
    }

    @Test void successfulAnalysisUsesOnlyPublicPromptAndReusesSavedContent() {
        var tutor = mock(AssignmentTutor.class);
        var service = service(tutor);
        when(tutor.explain(PUBLIC_PROMPT)).thenReturn("合成辅导");
        when(data.find(5, 42, 3)).thenReturn(null, "合成辅导");
        assertEquals("合成辅导", service.generate(2, 5, 3).answer());
        assertEquals("合成辅导", service.generate(2, 5, 3).answer());
        verify(tutor).explain(PUBLIC_PROMPT);
        verify(data).save(5, 42, 3, "合成辅导");
    }

    @Test void archivedCourseReadsExistingAnswerAndRejectsNewGenerationBeforeCallingTutor() {
        var tutor = mock(AssignmentTutor.class);
        var service = service(tutor);
        when(assignments.learnerContext(2, 5, 3)).thenReturn(new LearnerContext(PUBLIC_PROMPT, false));
        assertEquals("READ_ONLY", service.read(2, 5, 3).status());
        assertEquals(409, assertThrows(ApiException.class, () -> service.generate(2, 5, 3)).status);
        when(data.find(5, 42, 3)).thenReturn("本人的历史辅导");
        assertEquals("本人的历史辅导", service.read(2, 5, 3).answer());
        assertEquals("本人的历史辅导", service.generate(2, 5, 3).answer());
        verifyNoInteractions(tutor);
        verify(data, never()).save(anyLong(), anyLong(), anyInt(), anyString());
    }

    @Test void answerThatCompletesAfterArchiveIsRejectedAtPersistence() {
        var tutor = mock(AssignmentTutor.class);
        var service = service(tutor);
        when(tutor.explain(PUBLIC_PROMPT)).thenReturn("合成辅导");
        doThrow(ApiException.conflict("归档课程只读")).when(assignments).lockAnalysisWrite(2, 5, 3);
        assertEquals(409, assertThrows(ApiException.class, () -> service.generate(2, 5, 3)).status);
        verify(tutor).explain(PUBLIC_PROMPT);
        verify(data, never()).save(anyLong(), anyLong(), anyInt(), anyString());
    }

    private AssignmentAnalysis service(AssignmentTutor tutor) {
        var pool = new TutorCalls(tutor, Duration.ofSeconds(2));
        calls.add(pool);
        return new AssignmentAnalysis(assignments, data, new AnalysisAnswers(assignments, data), pool);
    }

    private static void student(long id) {
        CurrentUser.Principal principal = new CurrentUser.Principal() {
            public long id() { return id; }
            public String role() { return "STUDENT"; }
        };
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(principal, null, List.of()));
    }
}
