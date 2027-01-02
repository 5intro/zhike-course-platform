package org.courseplatform.assignment.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;
import org.courseplatform.assignment.application.AssignmentModels.*;
import org.courseplatform.assignment.infrastructure.AssignmentMapper;
import org.courseplatform.assignment.infrastructure.AssignmentMapper.Assignment;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.PageResult;
import org.springframework.stereotype.Service;

@Service
public class AssignmentQueries {
    private final CoursePort courses;
    private final AssignmentMapper assignments;
    private final AssignmentAccess access;
    private final Clock clock;

    public AssignmentQueries(CoursePort courses, AssignmentMapper assignments, AssignmentAccess access, Clock clock) {
        this.courses = courses;
        this.assignments = assignments;
        this.access = access;
        this.clock = clock;
    }

    public PageResult<Summary> list(long courseId, int page, int size) {
        var actor = CurrentUser.get();
        courses.visible(courseId);
        Long studentId = actor.role().equals("STUDENT") ? actor.id() : null;
        var now = OffsetDateTime.now(clock);
        var items = assignments.list(courseId, studentId, now, size, PageResult.offset(page, size)).stream().map(item -> {
            var status = item.publishedVersion() == null ? "DRAFT" :
                now.isBefore(item.opensAt()) ? "SCHEDULED" : now.isBefore(item.dueAt()) ? "OPEN" : "CLOSED";
            return new Summary(Long.toString(item.id()), item.title(), status, item.opensAt(), item.dueAt());
        }).toList();
        return new PageResult<>(items, assignments.count(courseId, studentId, now), page, size);
    }

    public DraftView draft(long courseId, long id) {
        var course = courses.requireTeacher(courseId, false);
        return draftView(access.get(courseId, id), course.status());
    }

    public PageResult<Version> versions(long courseId, long id, int page, int size) {
        courses.requireTeacher(courseId, false);
        var assignment = access.get(courseId, id);
        var items = assignments.versions(id, size, PageResult.offset(page, size));
        return new PageResult<>(items, assignment.draftVersion(), page, size);
    }

    DraftView draftView(Assignment assignment, String courseStatus) {
        long id = assignment.id();
        int draftNo = assignment.draftVersion();
        var draft = assignments.version(id, draftNo);
        var active = assignment.publishedVersion();
        var effective = active == null || active == draftNo ? draft : assignments.version(id, active);
        var now = OffsetDateTime.now(clock);
        return new DraftView(Long.toString(id), draft, active,
            active == null ? "DRAFT" : AssignmentAccess.schedule(effective, now), !courseStatus.equals("ARCHIVED"),
            ids(assignments.classes(id, draftNo)), ids(assignments.knowledge(id, draftNo)),
            assignments.countRecipients(id), assignments.countSubmitted(id));
    }

    private static List<String> ids(List<Long> ids) {
        return ids.stream().map(String::valueOf).toList();
    }
}
