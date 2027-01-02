package org.courseplatform.assignment.api;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;
import org.courseplatform.assignment.application.AssignmentAccess;
import org.courseplatform.assignment.application.AssignmentModels.SubmitInput;
import org.courseplatform.assignment.application.AssignmentModels.Version;
import org.courseplatform.assignment.application.AssignmentSubmissions;
import org.courseplatform.assignment.infrastructure.AssignmentMapper;
import org.courseplatform.assignment.infrastructure.AssignmentMapper.Assignment;
import org.courseplatform.assignment.infrastructure.SubmissionMapper;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.platform.audit.AuditLog;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

public class SubmissionScenario {
    public static final long COURSE = 2;
    public static final long ASSIGNMENT = 5;
    public static final long STUDENT = 42;
    public static final int VERSION = 3;
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2027-01-02T08:15:00Z");
    private static final UUID REQUEST = UUID.fromString("cc700000-0000-4000-8000-000000000003");
    private final SubmissionMapper rows = mock(SubmissionMapper.class);
    private final AssignmentAccess access;
    private final AssignmentSubmissions submissions;

    public SubmissionScenario() {
        var clock = Clock.fixed(NOW.toInstant(), ZoneOffset.UTC);
        var courses = mock(CoursePort.class);
        var assignments = mock(AssignmentMapper.class);
        var version = new Version(VERSION, "合成题面", "合成要求", NOW.minusMinutes(15), NOW.plusMinutes(45), "", NOW, NOW);
        when(courses.visible(COURSE)).thenReturn(new CourseView("2", "", "", "合成课程", "", "", "OPEN", 0, ""));
        when(assignments.find(COURSE, ASSIGNMENT)).thenReturn(new Assignment(ASSIGNMENT, VERSION, VERSION));
        when(assignments.version(ASSIGNMENT, VERSION)).thenReturn(version);
        when(rows.lockPublishedVersion(COURSE, ASSIGNMENT)).thenReturn(VERSION);
        when(rows.lockRecipient(ASSIGNMENT, STUDENT)).thenReturn(STUDENT);
        when(rows.isRecipient(ASSIGNMENT, STUDENT)).thenReturn(true);
        when(rows.nextNumber(ASSIGNMENT, STUDENT)).thenReturn(1);
        access = new AssignmentAccess(courses, assignments, rows, clock);
        submissions = new AssignmentSubmissions(access, rows, mock(AuditLog.class), clock);
    }

    public AssignmentContextPort context() {
        return access;
    }

    public void submitAndVerifyInsert() {
        var submitted = submissions.submit(COURSE, ASSIGNMENT, new SubmitInput(VERSION, REQUEST, "合成提交"));
        assertEquals(1, submitted.submissionNo());
        assertEquals(VERSION, submitted.assignmentVersionNo());
        assertEquals("合成提交", submitted.body());
        verify(rows).insert(ASSIGNMENT, STUDENT, REQUEST, submitted);
    }
}
