package org.courseplatform.assignment.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.courseplatform.assignment.application.AssignmentModels.Submission;
import org.courseplatform.assignment.application.AssignmentModels.SubmitInput;
import org.courseplatform.assignment.application.AssignmentModels.Version;
import org.courseplatform.assignment.infrastructure.AssignmentMapper;
import org.courseplatform.assignment.infrastructure.AssignmentMapper.Assignment;
import org.courseplatform.assignment.infrastructure.SubmissionMapper;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AssignmentSubmissionTest {
    private static final OffsetDateTime OPEN = OffsetDateTime.parse("2027-01-01T08:00:00Z");
    private static final OffsetDateTime DUE = OPEN.plusHours(1);
    private static final UUID FIRST = UUID.fromString("cc700000-0000-4000-8000-000000000001");
    private static final UUID SECOND = UUID.fromString("cc700000-0000-4000-8000-000000000002");
    private final CoursePort courses = mock(CoursePort.class);
    private final AssignmentMapper data = mock(AssignmentMapper.class);
    private final SubmissionMapper submissions = mock(SubmissionMapper.class);
    private final AuditLog audit = mock(AuditLog.class);

    @BeforeEach void setUp() {
        actor(21, "STUDENT");
        when(courses.visible(2)).thenReturn(new CourseView("2", "", "", "合成课程", "", "", "OPEN", 0, ""));
        when(submissions.lockPublishedVersion(2, 11)).thenReturn(1);
        when(submissions.lockRecipient(11, 21)).thenReturn(21L);
        when(submissions.isRecipient(11, 21)).thenReturn(true);
        when(data.find(2, 11)).thenReturn(new Assignment(11, 1, 1));
        when(data.version(11, 1)).thenReturn(version(1, OPEN));
        when(data.version(11, 2)).thenReturn(version(2, OPEN.plusMinutes(5)));
    }

    @AfterEach void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test void replayKeepsFirstSubmissionAndRevisionChangesOnlyTheNextSubmission() {
        var now = OPEN.plusMinutes(15);
        var api = at(now);
        when(submissions.nextNumber(11, 21)).thenReturn(1, 2);
        var input = new SubmitInput(1, FIRST, "合成文本");
        var first = api.submit(2, 11, input);
        when(submissions.findReplay(11, 21, FIRST)).thenReturn(first);
        assertEquals(first, at(DUE).submit(2, 11, input));
        when(submissions.lockPublishedVersion(2, 11)).thenReturn(2);
        var second = api.submit(2, 11, new SubmitInput(2, SECOND, "合成重交"));
        assertEquals(new Submission(1, 1, "合成文本", now), first);
        assertEquals(new Submission(2, 2, "合成重交", now), second);
        verify(submissions).insert(11, 21, FIRST, first);
        verify(submissions).insert(11, 21, SECOND, second);
        verify(submissions, times(2)).nextNumber(11, 21);
    }

    @Test void reuseOfRequestKeyWithDifferentPayloadAndStaleFreshVersionAreRejected() {
        var api = at(OPEN);
        when(submissions.findReplay(11, 21, FIRST)).thenReturn(new Submission(1, 1, "已保存", OPEN));
        assertEquals(409, assertThrows(ApiException.class, () -> api.submit(2, 11, new SubmitInput(1, FIRST, "另一正文"))).status);
        assertEquals(409, assertThrows(ApiException.class, () -> api.submit(2, 11, new SubmitInput(2, SECOND, "新正文"))).status);
        verify(submissions, never()).insert(anyLong(), anyLong(), any(), any());
    }

    @Test void serverClockUsesInclusiveOpenAndExclusiveDue() {
        when(submissions.nextNumber(11, 21)).thenReturn(1, 2);
        var input = new SubmitInput(1, FIRST, "合成文本");
        assertThrows(ApiException.class, () -> at(OPEN.minusNanos(1_000_000)).submit(2, 11, input));
        assertEquals(OPEN, at(OPEN).submit(2, 11, input).submittedAt());
        var last = DUE.minusNanos(1_000_000);
        assertEquals(last, at(last).submit(2, 11, new SubmitInput(1, SECOND, "合成重交")).submittedAt());
        assertEquals(409, assertThrows(ApiException.class, () -> at(DUE).submit(2, 11, input)).status);
        verify(submissions, times(2)).insert(anyLong(), anyLong(), any(), any());
    }

    @Test void ownHistoryUsesSessionAndOtherUsersCannotReadDraftsOrAnotherCourse() {
        var api = at(OPEN);
        var own = new Submission(2, 1, "本人正文", OPEN);
        when(submissions.history(11, 21, 20, 0)).thenReturn(List.of(own));
        when(submissions.count(11, 21)).thenReturn(1L);
        assertEquals(List.of(own), api.history(2, 11, 1, 20).items());
        actor(22, "STUDENT");
        assertEquals(404, assertThrows(ApiException.class, () -> api.history(2, 11, 1, 20)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> api.submit(2, 11, new SubmitInput(1, FIRST, "未入名单"))).status);
        verify(submissions, never()).history(eq(11L), eq(22L), anyInt(), anyInt());

        actor(21, "STUDENT");
        when(courses.visible(3)).thenReturn(new CourseView("3", "", "", "另一合成课程", "", "", "OPEN", 0, ""));
        var access = access(OPEN);
        assertEquals(404, assertThrows(ApiException.class, () -> access.learnerContext(3, 11, 1)).status);
        when(data.version(11, 2)).thenReturn(version(2, null));
        assertEquals(404, assertThrows(ApiException.class, () -> access.learnerContext(2, 11, 2)).status);
        assertEquals("合成题面", access.learnerContext(2, 11, 1).prompt().requirements());
        actor(8, "TEACHER");
        assertEquals(403, assertThrows(ApiException.class, () -> api.history(2, 11, 1, 20)).status);
    }

    @Test void archivedCourseKeepsReadablePromptButDisallowsAnswerWrites() {
        var access = access(OPEN);
        when(courses.visible(2)).thenReturn(new CourseView("2", "", "", "合成课程", "", "", "ARCHIVED", 0, ""));
        var context = access.learnerContext(2, 11, 1);
        assertEquals("合成题面", context.prompt().requirements());
        assertFalse(context.canGenerate());
        assertEquals(409, assertThrows(ApiException.class, () -> access.lockAnalysisWrite(2, 11, 1)).status);
        var order = inOrder(submissions, courses);
        order.verify(submissions).lockPublishedVersion(2, 11);
        order.verify(courses).visible(2);
    }

    private AssignmentSubmissions at(OffsetDateTime now) {
        return new AssignmentSubmissions(access(now), submissions, audit, Clock.fixed(now.toInstant(), ZoneOffset.UTC));
    }

    private AssignmentAccess access(OffsetDateTime now) {
        return new AssignmentAccess(courses, data, submissions, Clock.fixed(now.toInstant(), ZoneOffset.UTC));
    }

    private static Version version(int number, OffsetDateTime released) {
        return new Version(number, "合成作业", "合成题面", OPEN, DUE, "修订", OPEN, released);
    }

    private static void actor(long id, String role) {
        CurrentUser.Principal principal = new CurrentUser.Principal() {
            public long id() { return id; }
            public String role() { return role; }
        };
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(principal, null, List.of()));
    }
}
