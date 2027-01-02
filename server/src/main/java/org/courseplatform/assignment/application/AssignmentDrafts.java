package org.courseplatform.assignment.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import org.courseplatform.assignment.application.AssignmentModels.*;
import org.courseplatform.assignment.infrastructure.AssignmentMapper;
import org.courseplatform.assignment.infrastructure.AssignmentMapper.Assignment;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AssignmentDrafts {
    private final CoursePort courses;
    private final AssignmentMapper assignments;
    private final AssignmentAccess access;
    private final AssignmentQueries queries;
    private final AuditLog audit;
    private final Clock clock;

    public AssignmentDrafts(CoursePort courses, AssignmentMapper assignments, AssignmentAccess access,
                            AssignmentQueries queries, AuditLog audit, Clock clock) {
        this.courses = courses;
        this.assignments = assignments;
        this.access = access;
        this.queries = queries;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional
    public DraftView create(long courseId, DraftInput input) {
        var status = writableCourse(courseId);
        if (input.expectedVersion() != 0) throw ApiException.invalid("新草稿的预期版本号须为零");
        return append(assignments.create(courseId), null, status, input);
    }

    @Transactional
    public DraftView update(long courseId, long id, DraftInput input) {
        var status = writableCourse(courseId);
        var assignment = access.get(courseId, id);
        if (input.expectedVersion() != assignment.draftVersion()) {
            throw new DraftReviewRequired("草稿已有更新，请重新读取再编辑");
        }
        if (input.reason().isBlank()) throw ApiException.invalid("请填写修订原因");
        return append(id, assignment, status, input);
    }

    private DraftView append(long id, Assignment prior, String status, DraftInput input) {
        int next = prior == null ? 1 : prior.draftVersion() + 1;
        var opensAt = input.opensAt().truncatedTo(ChronoUnit.MILLIS);
        var dueAt = input.dueAt().truncatedTo(ChronoUnit.MILLIS);
        if (!opensAt.isBefore(dueAt)) throw ApiException.invalid("开放时间必须早于截止时间");
        var classIds = parseIds(input.classIds());
        var knowledgeIds = parseIds(input.knowledgeIds());
        Integer published = prior == null ? null : prior.publishedVersion();
        if (published != null) {
            var active = assignments.version(id, published);
            if (!opensAt.isEqual(active.opensAt()) || !dueAt.isEqual(active.dueAt()) || !classIds.equals(assignments.classes(id, published))) {
                throw new DraftReviewRequired("题面修订须保留已发布的班级和时间");
            }
        }
        var v = new Version(next, plain(input.title()), plain(input.requirements()), opensAt, dueAt, plain(input.reason()),
            OffsetDateTime.now(clock), null);
        assignments.insertVersion(id, v);
        classIds.forEach(classId -> assignments.addClass(id, next, classId));
        knowledgeIds.forEach(knowledgeId -> assignments.addKnowledge(id, next, knowledgeId));
        assignments.setDraft(id, next);
        audit.record(CurrentUser.get().id(), "ASSIGNMENT_DRAFT_SAVED", "ASSIGNMENT", Long.toString(id), "题面版本 " + next);
        return queries.draftView(new Assignment(id, next, published), status);
    }

    private String writableCourse(long courseId) {
        var status = courses.requireTeacher(courseId, true).status();
        if (status.equals("ARCHIVED")) throw new DraftReviewRequired("归档课程只读");
        return status;
    }

    private static List<Long> parseIds(List<String> ids) {
        try {
            return ids.stream().map(Long::parseLong).distinct().sorted().toList();
        } catch (NumberFormatException e) {
            throw ApiException.invalid("班级或知识点编号超出范围");
        }
    }

    static String plain(String value) {
        if (value.indexOf(0) >= 0) throw ApiException.invalid("文字包含不支持的字符");
        return value.strip();
    }
}
