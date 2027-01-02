package org.courseplatform.experiment.application;

import org.courseplatform.classroom.api.ClassroomRosterPort;
import org.courseplatform.course.api.CourseActivityPort;
import org.courseplatform.experiment.api.ExperimentKnowledgePort;
import org.courseplatform.experiment.api.ExperimentKnowledgePort.Point;
import org.courseplatform.experiment.application.ExperimentModels.*;
import org.courseplatform.experiment.infrastructure.ExperimentMapper;
import org.courseplatform.experiment.infrastructure.ExperimentMapper.Experiment;
import org.courseplatform.experiment.infrastructure.ExperimentMapper.Version;
import org.courseplatform.experiment.infrastructure.LabSubmissionMapper;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;

@Service
public class ExperimentService implements CourseActivityPort.Contributor {
    private final ExperimentMapper experiments;
    private final LabSubmissionMapper submissions;
    private final LabAccess access;
    private final ClassroomRosterPort roster;
    private final ObjectProvider<ExperimentKnowledgePort> knowledge;
    private final RunnerPort runner;
    private final LabIdempotency idempotency;
    private final AuditLog audit;
    private final Clock clock;

    public ExperimentService(ExperimentMapper experiments, LabSubmissionMapper submissions, LabAccess access,
                             ClassroomRosterPort roster, ObjectProvider<ExperimentKnowledgePort> knowledge,
                             RunnerPort runner, LabIdempotency idempotency, AuditLog audit, Clock clock) {
        this.experiments = experiments;
        this.submissions = submissions;
        this.access = access;
        this.roster = roster;
        this.knowledge = knowledge;
        this.runner = runner;
        this.idempotency = idempotency;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResult<Summary> list(long course, int page, int size) {
        var actor = CurrentUser.get();
        access.course(course);
        boolean teacher = "TEACHER".equals(actor.role());
        int offset = PageResult.offset(page, size);
        var now = OffsetDateTime.now(clock);
        var rows = experiments.list(course, actor.id(), teacher, size, offset).stream()
                .map(row -> summary(row, selectedVersion(row, actor), actor, now)).toList();
        return new PageResult<>(rows, experiments.count(course, actor.id(), teacher), page, size);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Detail detail(long id) {
        var actor = CurrentUser.get();
        var row = access.experiment(id);
        access.course(row.courseId());
        return detail(row, selectedVersion(row, actor), actor);
    }

    public List<Point> knowledgePoints(long course) {
        access.teacherCourse(course, false);
        return List.copyOf(knowledgeProvider().selectable(course));
    }

    private ExperimentKnowledgePort knowledgeProvider() {
        var provider = knowledge.getIfAvailable();
        if (provider == null) {
            throw new ApiException(503, "KNOWLEDGE_UNAVAILABLE", "课程知识点服务暂不可用");
        }
        return provider;
    }

    @Transactional
    public Detail create(Edit form, String key) {
        var actor = CurrentUser.get();
        long course = LabAccess.id(form.courseId());
        LabAccess.writable(access.teacherCourse(course, true));
        var request = idempotency.request(actor.id(), "CREATE:" + course, key, form);
        Long existing = idempotency.existing(request);
        if (existing != null) return detail(existing);

        validate(course, form);
        long id = experiments.create(course, actor.id());
        long version = experiments.createVersion(id, 1, form);
        setContents(version, form);
        experiments.setDraft(id, version);
        idempotency.save(request, id);
        audit.record(actor.id(), "EXPERIMENT_CREATED", "EXPERIMENT", Long.toString(id), "新建实验草稿");
        return detail(id);
    }

    @Transactional
    public Detail update(long id, Edit form) {
        var actor = CurrentUser.get();
        var row = access.teacherExperiment(id, true);
        LabAccess.writable(access.teacherCourse(row.courseId(), false));
        if (row.courseId() != LabAccess.id(form.courseId())) throw ApiException.invalid("实验不能更换所属课程");
        checkRevision(row, form.version());
        validate(row.courseId(), form);
        long version;
        if (row.draftVersionId() == null) {
            int next = experiments.version(row.publishedVersionId()).versionNo() + 1;
            version = experiments.createVersion(id, next, form);
        } else {
            version = row.draftVersionId();
            if (experiments.editVersion(version, form) != 1) throw ApiException.conflict("实验已发布，请刷新");
            experiments.deleteClasses(version);
            experiments.deleteKnowledge(version);
            experiments.deleteCases(version);
        }
        setContents(version, form);
        experiments.setDraft(id, version);
        audit.record(actor.id(), "EXPERIMENT_EDITED", "EXPERIMENT", Long.toString(id), "保存实验草稿");
        return detail(id);
    }

    @Transactional
    public Detail publish(long id, Publish form, String key) {
        var actor = CurrentUser.get();
        var row = access.teacherExperiment(id, true);
        var request = idempotency.request(actor.id(), "PUBLISH:" + id, key, form);
        Long existing = idempotency.existing(request);
        if (existing != null) return detail(row, experiments.version(existing), actor);
        LabAccess.open(access.teacherCourse(row.courseId(), false));
        checkRevision(row, form.version());
        if (row.draftVersionId() == null) throw ApiException.conflict("没有待发布的实验草稿");
        var version = experiments.version(row.draftVersionId());
        var now = OffsetDateTime.now(clock);
        if (!now.isBefore(version.closesAt())) throw ApiException.invalid("实验截止时间已过");
        if (experiments.cases(version.id(), false, Visibility.HIDDEN).isEmpty()) {
            throw ApiException.invalid("发布实验至少需要一个隐藏用例");
        }
        validateKnowledge(row.courseId(), experiments.knowledgePoints(version.id()));
        var recipients = roster.activeStudents(row.courseId(), experiments.classes(version.id()));
        if (recipients.isEmpty()) throw ApiException.conflict("所选班级没有有效选课学生");
        // Keep INSERT under the PostgreSQL parameter limit for large rosters.
        for (int i = 0; i < recipients.size(); i += 500) {
            experiments.addRecipients(version.id(), recipients.subList(i, Math.min(i + 500, recipients.size())));
        }
        if (experiments.freeze(version.id(), now) != 1) throw ApiException.conflict("实验版本已冻结");
        experiments.setPublished(id, version.id());
        idempotency.save(request, version.id());
        audit.record(actor.id(), "EXPERIMENT_PUBLISHED", "EXPERIMENT", Long.toString(id),
                "发布版本 " + version.versionNo() + "，名单人数 " + recipients.size());
        return detail(id);
    }

    @Override
    public List<String> blockers(long courseId) {
        return experiments.blocksArchive(courseId, OffsetDateTime.now(clock)) ? List.of("仍开放或正在评测的实验") : List.of();
    }

    private Version selectedVersion(Experiment row, CurrentUser actor) {
        boolean teacher = "TEACHER".equals(actor.role());
        Long id = teacher && row.draftVersionId() != null ? row.draftVersionId() : row.publishedVersionId();
        if (id == null || (!teacher && !experiments.hasRecipient(id, actor.id()))) throw ApiException.missing();
        return experiments.version(id);
    }

    private Summary summary(Experiment row, Version version, CurrentUser actor, OffsetDateTime now) {
        boolean teacher = "TEACHER".equals(actor.role());
        boolean published = row.publishedVersionId() != null;
        return new Summary(Long.toString(row.id()), Long.toString(row.courseId()), version.title(),
                published ? "PUBLISHED" : "DRAFT", teacher && row.draftVersionId() != null,
                teacher ? row.revision() : version.versionNo(), Long.toString(version.id()),
                published ? Long.toString(row.publishedVersionId()) : null, version.opensAt(), version.closesAt(), now,
                teacher ? null : submissions.highest(row.id(), actor.id()));
    }

    private Detail detail(Experiment row, Version version, CurrentUser actor) {
        boolean teacher = "TEACHER".equals(actor.role());
        var now = OffsetDateTime.now(clock);
        var basic = summary(row, version, actor, now);
        var cases = experiments.cases(version.id(), teacher, Visibility.PUBLIC).stream()
                .map(c -> new CaseView(Long.toString(c.id()), c.stdin(), c.expectedOutput(), c.visibility())).toList();
        boolean accepting = !teacher && isOpen(version, now) && "OPEN".equals(access.course(row.courseId()).status());
        return new Detail(basic.id(), basic.courseId(), basic.title(), basic.status(), basic.hasDraft(), basic.version(),
                basic.experimentVersionId(), basic.publishedVersionId(), basic.opensAt(), basic.closesAt(), basic.serverTime(),
                basic.highestScore(), version.description(), version.inputDescription(), version.outputDescription(),
                version.timeLimitMs(), version.memoryLimitMiB(),
                teacher ? stringifyIds(experiments.classes(version.id())) : List.of(),
                stringifyIds(experiments.knowledgePoints(version.id())), cases, accepting, runner.configured());
    }

    static boolean isOpen(Version version, OffsetDateTime now) {
        return !now.isBefore(version.opensAt()) && now.isBefore(version.closesAt());
    }

    private void validate(long courseId, Edit form) {
        if (!form.opensAt().isBefore(form.closesAt())) throw ApiException.invalid("开放时间必须早于截止时间");
        var classIds = ids(form.classIds());
        if (!roster.linkedClasses(courseId, classIds)) throw ApiException.invalid("所选班级必须已关联课程");
        validateKnowledge(courseId, ids(form.knowledgePointIds()));
        int total = 0;
        for (var item : form.cases()) {
            total += bytes(item.stdin(), 131072, "单个用例输入");
            total += bytes(item.expectedOutput(), 65536, "单个用例期望输出");
        }
        if (total > 524288) throw tooLarge("用例文本合计超过 512 KiB");
        for (String value : List.of(form.title(), form.description(), form.inputDescription(), form.outputDescription())) {
            if (value.indexOf(0) >= 0) throw ApiException.invalid("文本不能包含空字符");
        }
    }

    private void validateKnowledge(long courseId, List<Long> ids) {
        if (ids.isEmpty()) return;
        knowledgeProvider().requireActiveNodes(courseId, ids);
    }

    private void setContents(long version, Edit form) {
        for (long cls : ids(form.classIds())) experiments.addClass(version, cls);
        for (long node : ids(form.knowledgePointIds())) experiments.addKnowledge(version, node);
        int order = 0;
        for (var item : form.cases()) {
            experiments.addCase(version, ++order, item.visibility(), item.stdin(), item.expectedOutput());
        }
    }

    private static void checkRevision(Experiment row, Integer version) {
        if (version == null) throw ApiException.invalid("请提供实验修改版本");
        if (row.revision() != version) throw ApiException.conflict("实验已被其他页面修改，请刷新");
    }

    private static List<Long> ids(List<String> values) {
        var ids = values.stream().map(LabAccess::id).toList();
        if (new HashSet<>(ids).size() != ids.size()) throw ApiException.invalid("请选择不同的班级或知识点");
        return ids;
    }

    private static List<String> stringifyIds(List<Long> values) {
        return values.stream().map(Object::toString).toList();
    }

    static int bytes(String text, int max, String label) {
        if (text.indexOf(0) >= 0 || !StandardCharsets.UTF_8.newEncoder().canEncode(text)) {
            throw ApiException.invalid(label + "包含无效字符");
        }
        int size = text.getBytes(StandardCharsets.UTF_8).length;
        if (size > max) throw tooLarge(label + "超出允许大小");
        return size;
    }

    private static ApiException tooLarge(String message) {
        return new ApiException(413, "TOO_LARGE", message);
    }
}
