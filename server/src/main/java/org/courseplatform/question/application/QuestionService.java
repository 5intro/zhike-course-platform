package org.courseplatform.question.application;

import java.util.List;
import java.util.Map;
import java.util.Set;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.courseplatform.question.domain.QuestionChange;
import org.courseplatform.question.domain.QuestionInput;
import org.courseplatform.question.domain.QuestionInput.Content;
import org.courseplatform.question.domain.QuestionState;
import org.courseplatform.question.domain.QuestionState.Status;
import org.courseplatform.question.infrastructure.QuestionMapper;
import org.courseplatform.question.infrastructure.QuestionMapper.DetailRow;
import org.courseplatform.question.infrastructure.QuestionMapper.Filter;
import org.courseplatform.question.domain.QuestionView.Detail;
import org.courseplatform.question.domain.QuestionView.Summary;
import org.courseplatform.question.domain.QuestionView.TypeName;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

@Service
public class QuestionService {
    public record Catalog(String courseTitle, boolean readOnly, List<TypeName> types) {}

    private final CoursePort courses;
    private final QuestionMapper questions;
    private final AuditLog audit;
    private final ObjectMapper json;

    public QuestionService(CoursePort courses, QuestionMapper questions, AuditLog audit, ObjectMapper json) {
        this.courses = courses;
        this.questions = questions;
        this.audit = audit;
        this.json = json;
    }

    public Catalog catalog(long courseId) {
        var course = courses.requireTeacher(courseId, false);
        return new Catalog(course.title(), "ARCHIVED".equals(course.status()), questions.types(courseId));
    }

    @Transactional
    public TypeName rename(long courseId, String code, Map<String, Object> body) {
        requireWritable(courseId);
        var type = QuestionInput.type(code);
        if (!body.keySet().equals(Set.of("displayName"))) {
            throw new QuestionInput.Invalid("displayName", "请仅填写题型显示名");
        }
        String name = QuestionInput.text(body.get("displayName"), "displayName", 40, false);
        questions.rename(courseId, type, name);
        audit.record(CurrentUser.get().id(), "QUESTION_TYPE_RENAMED", "COURSE", Long.toString(courseId), code);
        return new TypeName(code, name);
    }

    @Transactional
    public Summary create(Map<String, Object> body) {
        var input = QuestionInput.parse(body);
        requireWritable(input.courseId());
        long actor = CurrentUser.get().id();
        long id = questions.create(input, actor);
        insertVersion(id, 1, input);
        String key = Long.toString(id);
        audit.record(actor, "QUESTION_CREATED", "QUESTION", key, input.typeCode().name());
        return new Summary(key, input.typeCode().name(), input.difficulty().name(), input.stem(), 1, Status.DRAFT);
    }

    @Transactional
    public Summary revise(long id, Map<String, Object> body) {
        var revision = QuestionChange.revision(body);
        var input = revision.input();
        requireWritable(input.courseId());
        var current = requireQuestion(input.courseId(), id);
        revision.expected().requireCurrent(current.version(), current.status());
        if (current.typeCode() != input.typeCode()) {
            throw new QuestionInput.Invalid("typeCode", "已建题目不能更改题型，请新建题目");
        }
        if (current.version() == Integer.MAX_VALUE) {
            throw ApiException.conflict("题目已达到版本上限");
        }
        int next = current.version() + 1;
        insertVersion(id, next, input);
        questions.pointToVersion(input.courseId(), id, next);
        audit.record(CurrentUser.get().id(), "QUESTION_REVISED", "QUESTION", current.id(), "version=" + next);
        return new Summary(current.id(), current.typeCode().name(), input.difficulty().name(),
                input.stem(), next, current.status());
    }

    @Transactional
    public Summary changeStatus(long id, Map<String, Object> body) {
        var change = QuestionChange.status(body);
        requireWritable(change.courseId());
        var current = requireQuestion(change.courseId(), id);
        change.expected().requireCurrent(current.version(), current.status());
        QuestionState.requireTransition(current.status(), change.target());
        if (current.status() != change.target()) {
            questions.changeStatus(change.courseId(), id, change.target());
            audit.record(CurrentUser.get().id(), "QUESTION_STATUS_CHANGED", "QUESTION", current.id(), change.target().name());
        }
        return new Summary(current.id(), current.typeCode().name(), current.difficulty(), current.stem(),
                current.version(), change.target());
    }

    private void insertVersion(long id, int version, QuestionInput input) {
        questions.insertVersion(id, version, input, json.writeValueAsString(input.content()));
    }

    private void requireWritable(long courseId) {
        // The exam publisher takes the same lock before checking current source versions.
        courses.requireTeacher(courseId, true);
        if ("ARCHIVED".equals(courses.requireTeacher(courseId, false).status())) {
            throw ApiException.conflict("归档课程题库只读");
        }
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResult<Summary> list(long courseId, String code, String difficulty, String status, String q,
                                    int page, int size) {
        courses.requireTeacher(courseId, false);
        int offset = PageResult.offset(page, size);
        var filter = new Filter(courseId, code == null ? null : QuestionInput.type(code),
                difficulty == null ? null : QuestionInput.difficulty(difficulty),
                status == null ? null : Status.parse(status, "status"), QuestionInput.text(q, "q", 120, true));
        return new PageResult<>(questions.list(filter, size, offset), questions.count(filter), page, size);
    }

    public Detail detail(long courseId, long id) {
        courses.requireTeacher(courseId, false);
        var row = requireQuestion(courseId, id);
        return new Detail(row.id(), row.typeCode().name(), row.difficulty(), row.stem(), row.version(), row.status(),
                row.explanation(), json.readValue(row.content(), Content.class));
    }

    private DetailRow requireQuestion(long courseId, long id) {
        var row = questions.detail(courseId, id);
        if (row == null) throw ApiException.missing();
        return row;
    }
}
