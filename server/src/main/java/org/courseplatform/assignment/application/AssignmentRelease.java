package org.courseplatform.assignment.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;
import org.courseplatform.assignment.api.AssignmentKnowledge;
import org.courseplatform.assignment.api.AssignmentRoster;
import org.courseplatform.assignment.application.AssignmentModels.DraftView;
import org.courseplatform.assignment.infrastructure.AssignmentMapper;
import org.courseplatform.assignment.infrastructure.AssignmentMapper.Assignment;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AssignmentRelease {
    private final CoursePort courses;
    private final AssignmentMapper assignments;
    private final AssignmentAccess access;
    private final AssignmentQueries queries;
    private final AssignmentRoster roster;
    private final AssignmentKnowledge knowledge;
    private final AuditLog audit;
    private final Clock clock;

    public AssignmentRelease(CoursePort courses, AssignmentMapper assignments, AssignmentAccess access, AssignmentQueries queries,
                             ObjectProvider<AssignmentRoster> roster, ObjectProvider<AssignmentKnowledge> knowledge, AuditLog audit, Clock clock) {
        this.courses = courses;
        this.assignments = assignments;
        this.access = access;
        this.queries = queries;
        this.roster = roster.getIfAvailable();
        this.knowledge = knowledge.getIfAvailable();
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional
    public DraftView publish(long courseId, long id, int expectedVersion) {
        var course = courses.requireTeacher(courseId, true);
        if (course.status().equals("ARCHIVED")) throw new DraftReviewRequired("归档课程只读");
        if (!course.status().equals("OPEN")) throw ApiException.conflict("仅开放课程可以发布作业");
        var assignment = access.get(courseId, id);
        if (expectedVersion != assignment.draftVersion()) {
            throw new DraftReviewRequired("请刷新并核对待发布的题面版本");
        }
        if (Integer.valueOf(expectedVersion).equals(assignment.publishedVersion())) return queries.draftView(assignment, course.status());
        if (roster == null || knowledge == null) {
            throw new ApiException(503, "ASSIGNMENT_RELEASE_UNAVAILABLE", "发布所需的有效名单和知识点校验尚未接通");
        }
        var version = assignments.version(id, expectedVersion);
        knowledge.validate(courseId, assignments.knowledge(id, expectedVersion));
        List<Long> students = List.of();
        if (assignment.publishedVersion() == null) {
            var classes = assignments.classes(id, expectedVersion);
            if (classes.isEmpty()) throw ApiException.invalid("发布时至少选择一个关联班级");
            students = roster.eligibleStudents(courseId, classes).stream().distinct().toList();
            if (students.isEmpty()) throw ApiException.invalid("所选班级没有有效的应交学生");
        }
        var now = OffsetDateTime.now(clock);
        if (!now.isBefore(version.dueAt())) throw ApiException.conflict("截止时间已过");
        students.forEach(student -> assignments.addRecipient(id, student));
        assignments.markPublished(id, expectedVersion, now);
        assignments.setPublished(id, expectedVersion);
        audit.record(CurrentUser.get().id(), "ASSIGNMENT_PUBLISHED", "ASSIGNMENT", Long.toString(id), "题面版本 " + expectedVersion);
        return queries.draftView(new Assignment(id, expectedVersion, expectedVersion), course.status());
    }
}
