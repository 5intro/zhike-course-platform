package org.courseplatform.assignment.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import org.courseplatform.assignment.api.AssignmentContextPort;
import org.courseplatform.assignment.application.AssignmentModels.LearnerView;
import org.courseplatform.assignment.application.AssignmentModels.Version;
import org.courseplatform.assignment.infrastructure.AssignmentMapper;
import org.courseplatform.assignment.infrastructure.AssignmentMapper.Assignment;
import org.courseplatform.assignment.infrastructure.SubmissionMapper;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Service;

@Service
public class AssignmentAccess implements AssignmentContextPort {
    private final CoursePort courses;
    private final AssignmentMapper assignments;
    private final SubmissionMapper submissions;
    private final Clock clock;

    public AssignmentAccess(CoursePort courses, AssignmentMapper assignments, SubmissionMapper submissions, Clock clock) {
        this.courses = courses;
        this.assignments = assignments;
        this.submissions = submissions;
        this.clock = clock;
    }

    Assignment get(long courseId, long assignmentId) {
        var assignment = assignments.find(courseId, assignmentId);
        if (assignment == null) throw ApiException.missing();
        return assignment;
    }

    public LearnerView learner(long courseId, long assignmentId) {
        var course = learnerCourse(courseId);
        var version = visibleVersion(assignmentId, get(courseId, assignmentId).publishedVersion());
        var status = schedule(version, OffsetDateTime.now(clock));
        return new LearnerView(Long.toString(assignmentId), version.versionNo(), version.title(), version.requirements(),
            version.opensAt(), version.dueAt(), status, course.equals("OPEN") && status.equals("OPEN"));
    }

    @Override
    public LearnerContext learnerContext(long courseId, long assignmentId, int versionNo) {
        var status = learnerCourse(courseId);
        get(courseId, assignmentId);
        var version = visibleVersion(assignmentId, versionNo);
        return new LearnerContext(new Prompt(version.versionNo(), version.title(), version.requirements()), status.equals("OPEN"));
    }

    @Override
    public void lockAnalysisWrite(long courseId, long assignmentId, int versionNo) {
        if (submissions.lockPublishedVersion(courseId, assignmentId) == null) throw ApiException.missing();
        if (!learnerContext(courseId, assignmentId, versionNo).canGenerate()) {
            throw ApiException.conflict("归档课程只读");
        }
    }

    String learnerCourse(long courseId) {
        CurrentUser.get().require("STUDENT");
        return courses.visible(courseId).status();
    }

    Version visibleVersion(long id, Integer versionNo) {
        if (versionNo == null || !submissions.isRecipient(id, CurrentUser.get().id())) throw ApiException.missing();
        var version = assignments.version(id, versionNo);
        if (version == null || version.publishedAt() == null || OffsetDateTime.now(clock).isBefore(version.opensAt())) {
            throw ApiException.missing();
        }
        return version;
    }

    static String schedule(Version version, OffsetDateTime now) {
        if (now.isBefore(version.opensAt())) return "SCHEDULED";
        return now.isBefore(version.dueAt()) ? "OPEN" : "CLOSED";
    }
}
