package org.courseplatform.assignment.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import org.courseplatform.assignment.application.AssignmentModels.Submission;
import org.courseplatform.assignment.application.AssignmentModels.SubmitInput;
import org.courseplatform.assignment.infrastructure.SubmissionMapper;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AssignmentSubmissions {
    private final AssignmentAccess access;
    private final SubmissionMapper submissions;
    private final AuditLog audit;
    private final Clock clock;

    public AssignmentSubmissions(AssignmentAccess access, SubmissionMapper submissions, AuditLog audit, Clock clock) {
        this.access = access;
        this.submissions = submissions;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional
    public Submission submit(long courseId, long id, SubmitInput input) {
        var courseStatus = access.learnerCourse(courseId);
        var studentId = CurrentUser.get().id();
        var versionNo = submissions.lockPublishedVersion(courseId, id);
        if (versionNo == null || submissions.lockRecipient(id, studentId) == null) throw ApiException.missing();
        var version = access.visibleVersion(id, versionNo);
        var body = AssignmentDrafts.plain(input.body());

        var previous = submissions.findReplay(id, studentId, input.requestKey());
        if (previous != null) {
            if (!previous.body().equals(body) || previous.assignmentVersionNo() != input.assignmentVersionNo()) {
                throw ApiException.conflict("该请求键已用于另一份提交");
            }
            return previous;
        }
        var now = OffsetDateTime.now(clock);
        if (!courseStatus.equals("OPEN") || !AssignmentAccess.schedule(version, now).equals("OPEN")) {
            throw ApiException.conflict("当前不在可提交时间内");
        }
        if (versionNo != input.assignmentVersionNo()) throw ApiException.conflict("题面已更新，请刷新后重新核对");
        var result = new Submission(submissions.nextNumber(id, studentId), versionNo, body, now.truncatedTo(ChronoUnit.MILLIS));
        submissions.insert(id, studentId, input.requestKey(), result);
        audit.record(studentId, "ASSIGNMENT_SUBMITTED", "ASSIGNMENT", Long.toString(id), "提交序号 " + result.submissionNo());
        return result;
    }

    public PageResult<Submission> history(long courseId, long id, int page, int size) {
        access.learner(courseId, id);
        var studentId = CurrentUser.get().id();
        var items = submissions.history(id, studentId, size, PageResult.offset(page, size));
        return new PageResult<>(items, submissions.count(id, studentId), page, size);
    }
}
