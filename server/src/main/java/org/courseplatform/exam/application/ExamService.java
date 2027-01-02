package org.courseplatform.exam.application;

import static org.courseplatform.exam.domain.ExamModels.*;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import org.courseplatform.classroom.api.ClassroomRosterPort;
import org.courseplatform.course.api.CourseActivityPort;
import org.courseplatform.exam.api.ExamQuestionSource.Candidate;
import org.courseplatform.exam.domain.ExamRules;
import org.courseplatform.exam.infrastructure.ExamAttemptMapper;
import org.courseplatform.exam.infrastructure.ExamMapper;
import org.courseplatform.exam.infrastructure.ExamMapper.ExamRow;
import org.courseplatform.exam.infrastructure.ExamMapper.ListFilter;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ExamService implements CourseActivityPort.Contributor {
    private final ExamMapper exams;
    private final ExamAttemptMapper attempts;
    private final ExamAccess access;
    private final ClassroomRosterPort roster;
    private final ExamPaper paper;
    private final AuditLog audit;
    private final Clock clock;
    private final ExamRequests requests;

    ExamService(ExamMapper exams, ExamAttemptMapper attempts, ExamAccess access, ClassroomRosterPort roster,
                ExamPaper paper, AuditLog audit, Clock clock, ExamRequests requests) {
        this.exams = exams;
        this.attempts = attempts;
        this.access = access;
        this.roster = roster;
        this.paper = paper;
        this.audit = audit;
        this.clock = clock;
        this.requests = requests;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResult<Summary> list(Long courseId, Status status, int page, int size) {
        var actor = CurrentUser.get();
        boolean teacher = "TEACHER".equals(actor.role());
        if (!teacher) actor.require("STUDENT");
        int offset = PageResult.offset(page, size);
        var filter = new ListFilter(courseId, actor.id(), teacher, status == null ? null : status.name());
        Instant now = now();
        var items = exams.list(filter, size, offset).stream().map(row -> summary(row, teacher, now,
            row.attemptId(), row.attemptSubmittedAt())).toList();
        return new PageResult<>(items, exams.count(filter), page, size);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Detail detail(long id) {
        var actor = CurrentUser.get();
        if ("TEACHER".equals(actor.role())) return teacherDetail(access.teacher(id));
        var exam = access.student(id, actor.id());
        var attempt = attempts.find(id, actor.id());
        return new Detail(summary(exam, false, now(), attempt == null ? null : attempt.id(),
            attempt == null ? null : attempt.submittedAt()), List.of(), List.of());
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<PaperQuestion> preview(long id) {
        var exam = access.teacher(id);
        return paper.preview(exam.courseId(), exams.questions(id), exam.publishedAt() != null);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResult<Candidate> catalog(long courseId, String q, int page, int size) {
        // Read authorization must be independent of whether a question-bank provider is installed.
        access.teacherCourse(courseId);
        return paper.search(courseId, q, page, size);
    }

    @Transactional
    public Detail create(DraftInput input, String key) {
        long courseId = ExamRules.id(input.courseId());
        access.writableCourse(courseId);
        return requests.execute("CREATE", key, input, () -> createDraft(courseId, input));
    }

    private Detail createDraft(long courseId, DraftInput input) {
        var classIds = validateDraft(courseId, input);
        var actor = CurrentUser.get();
        long id = exams.create(courseId, actor.id(), input.title().strip(), input);
        writePicks(id, classIds, input.questions());
        audit.record(actor.id(), "EXAM_CREATED", "EXAM", Long.toString(id), "创建考试草稿");
        return teacherDetail(exams.get(id));
    }

    @Transactional
    public Detail update(long id, DraftInput input) {
        var existing = access.get(id);
        access.writableCourse(existing.courseId());
        var exam = exams.lock(id);
        if (exam.courseId() != ExamRules.id(input.courseId())) throw ApiException.invalid("考试所属课程不可修改");
        requireDraft(exam, input.version());
        var classIds = validateDraft(exam.courseId(), input);
        if (exams.update(id, input.title().strip(), input) != 1) throw ApiException.conflict("考试已被修改，请刷新后重试");
        exams.clearClasses(id);
        exams.clearQuestions(id);
        writePicks(id, classIds, input.questions());
        audit.record(CurrentUser.get().id(), "EXAM_UPDATED", "EXAM", Long.toString(id), "更新考试草稿");
        return teacherDetail(exams.get(id));
    }

    @Transactional
    public Detail publish(long id, int version, String key) {
        var existing = access.get(id);
        var course = access.writableCourse(existing.courseId());
        if (!"OPEN".equals(course.status())) throw ApiException.conflict("课程开放后才能发布考试");
        var exam = exams.lock(id);
        return requests.execute("PUBLISH:" + id, key, new VersionInput(version), () -> publishDraft(exam, version));
    }

    private Detail publishDraft(ExamRow exam, int version) {
        long id = exam.id();
        if (exam.publishedAt() != null && exam.version() == version + 1 && exam.resultsPublishedAt() == null) {
            return teacherDetail(exam);
        }
        requireDraft(exam, version);
        if (!now().isBefore(exam.opensAt())) throw ApiException.conflict("开始时间已到，请先调整考试时间");
        var picks = exams.questions(id);
        ExamRules.validateTotal(picks.stream().map(this::pick).toList());
        var classIds = exams.classIds(id);
        var students = roster.activeStudents(exam.courseId(), classIds);
        if (students.isEmpty()) throw ApiException.conflict("所选班级没有符合条件的应考学生");
        paper.freeze(exam.courseId(), picks);
        for (int offset = 0; offset < students.size(); offset += 500) {
            exams.freezeRecipients(id, students.subList(offset, Math.min(offset + 500, students.size())));
        }
        var now = now();
        if (!now.isBefore(exam.opensAt())) throw ApiException.conflict("考试已到开始时间，请调整后再发布");
        exams.publish(id, now);
        audit.record(CurrentUser.get().id(), "EXAM_PUBLISHED", "EXAM", Long.toString(id), "已冻结试卷和名单");
        return teacherDetail(exams.get(id));
    }

    @Override
    public List<String> blockers(long courseId) {
        return exams.hasUnreleasedExam(courseId) ? List.of("有尚未发布成绩的考试") : List.of();
    }

    private List<Long> validateDraft(long courseId, DraftInput input) {
        ExamRules.validateWindow(input.opensAt(), input.endsAt(), input.durationMinutes());
        if (!ExamRules.validText(input.title(), 120) || input.title().isBlank()) throw ApiException.invalid("考试标题无效");
        var classIds = input.classIds().stream().map(ExamRules::id).distinct().sorted().toList();
        if (classIds.size() != input.classIds().size() || !roster.linkedClasses(courseId, classIds)) {
            throw ApiException.invalid("只能选择当前课程关联的班级，班级不能重复");
        }
        if (input.questions().stream().map(q -> ExamRules.id(q.questionId())).distinct().count() != input.questions().size()) {
            throw ApiException.invalid("同一试题不能重复加入试卷");
        }
        return classIds;
    }

    private void writePicks(long id, List<Long> classIds, List<QuestionPick> questions) {
        classIds.forEach(classId -> exams.addClass(id, classId));
        for (int i = 0; i < questions.size(); i++) {
            var pick = questions.get(i);
            exams.addQuestion(id, ExamRules.id(pick.questionId()), i + 1, pick.points());
        }
    }

    private void requireDraft(ExamRow exam, int version) {
        if (exam.publishedAt() != null) throw ApiException.conflict("已发布试卷不可修改");
        if (exam.version() != version) throw ApiException.conflict("考试已被修改，请刷新后重试");
    }

    private QuestionPick pick(ExamMapper.QuestionRow row) {
        return new QuestionPick(Long.toString(row.sourceQuestionId()), row.points());
    }

    Detail teacherDetail(ExamRow exam) {
        return new Detail(summary(exam, true, now(), null, null),
            exams.classIds(exam.id()).stream().map(String::valueOf).toList(),
            exams.questions(exam.id()).stream().map(this::pick).toList());
    }

    private Summary summary(ExamRow row, boolean teacher, Instant now, Long attemptId, Instant submitted) {
        StudentState state = null;
        if (!teacher) {
            if (attemptId == null) state = now.isBefore(row.endsAt()) ? StudentState.NOT_STARTED : StudentState.ABSENT;
            else state = submitted == null ? StudentState.IN_PROGRESS : StudentState.SUBMITTED;
        }
        return new Summary(Long.toString(row.id()), Long.toString(row.courseId()), row.title(), row.status(),
            row.opensAt(), row.endsAt(), row.durationMinutes(), row.version(), state,
            attemptId == null ? null : attemptId.toString(), row.showSolutions(), now);
    }

    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
