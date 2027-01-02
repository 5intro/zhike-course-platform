package org.courseplatform.experiment.application;

import org.courseplatform.experiment.application.ExperimentModels.*;
import org.courseplatform.experiment.infrastructure.ExperimentMapper;
import org.courseplatform.experiment.infrastructure.LabSubmissionMapper;
import org.courseplatform.experiment.infrastructure.LabSubmissionMapper.Row;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;

@Service
public class LabSubmissionService {
    private final ExperimentMapper experiments;
    private final LabSubmissionMapper submissions;
    private final LabAccess access;
    private final LabIdempotency idempotency;
    private final RunnerPort runner;
    private final AuditLog audit;
    private final Clock clock;

    public LabSubmissionService(ExperimentMapper experiments, LabSubmissionMapper submissions, LabAccess access,
                                LabIdempotency idempotency, RunnerPort runner, AuditLog audit, Clock clock) {
        this.experiments = experiments;
        this.submissions = submissions;
        this.access = access;
        this.idempotency = idempotency;
        this.runner = runner;
        this.audit = audit;
        this.clock = clock;
    }

    @Transactional
    public Submission submit(long experimentId, Kind kind, Send form, String key) {
        var actor = CurrentUser.get();
        var observed = access.studentExperiment(experimentId);
        var course = access.lockVisibleCourse(observed.courseId());
        var experiment = experiments.lock(experimentId);
        long suppliedVersion = LabAccess.id(form.experimentVersionId());
        var request = idempotency.request(actor.id(), kind + ":" + experimentId, key, form);
        Long existing = idempotency.existing(request);
        if (existing != null) return view(submissions.find(existing), true);

        Long currentVersion = experiment.publishedVersionId();
        if (currentVersion == null || !experiments.hasRecipient(currentVersion, actor.id())) throw ApiException.missing();
        LabAccess.open(course);
        if (currentVersion != suppliedVersion) throw ApiException.conflict("实验已发布新版本，请刷新再提交");
        var version = experiments.version(currentVersion);
        if (!ExperimentService.isOpen(version, OffsetDateTime.now(clock))) {
            throw ApiException.conflict("当前不在实验提交时间内");
        }
        if (!"c".equals(form.language())) throw ApiException.invalid("实验只接受 C17 代码");
        if (form.sourceCode().codePoints().allMatch(LabSubmissionService::sourceWhitespace)) {
            throw ApiException.invalid("请输入 C17 代码");
        }
        ExperimentService.bytes(form.sourceCode(), 65536, "代码");
        var visibility = kind == Kind.SAMPLE ? Visibility.PUBLIC : Visibility.HIDDEN;
        if (experiments.cases(currentVersion, false, visibility).isEmpty()) {
            throw ApiException.invalid(kind == Kind.SAMPLE ? "这个实验没有可运行的公开样例" : "实验缺少正式评测用例");
        }
        reserveCapacity(actor.id());
        // Waiting for the queue lock must not extend the submission window.
        if (!ExperimentService.isOpen(version, OffsetDateTime.now(clock))) {
            throw ApiException.conflict("当前不在实验提交时间内");
        }
        long id = submissions.enqueue(experimentId, currentVersion, actor.id(), kind, form.sourceCode(),
                null, null, null);
        idempotency.save(request, id);
        return view(submissions.find(id), true);
    }

    @Transactional
    public Submission rejudge(long submissionId, Rejudge form, String key) {
        var actor = CurrentUser.get();
        actor.require("TEACHER");
        var original = requireSubmission(submissionId);
        var row = access.teacherExperiment(original.experimentId(), true);
        var request = idempotency.request(actor.id(), "REJUDGE:" + submissionId, key, form);
        Long existing = idempotency.existing(request);
        if (existing != null) return view(submissions.find(existing), true);

        LabAccess.open(access.teacherCourse(row.courseId(), false));
        if (original.kind() != Kind.FORMAL || original.status() != Status.COMPLETED) {
            throw ApiException.conflict("只有已完成的正式提交可以重评");
        }
        long version = LabAccess.id(form.experimentVersionId());
        if (row.publishedVersionId() == null || row.publishedVersionId() != version) {
            throw ApiException.conflict("重评必须使用当前已发布版本");
        }
        String reason = form.reason().strip();
        ExperimentService.bytes(reason, 2000, "重评原因");
        if (reason.isBlank()) throw ApiException.invalid("请输入重评原因");
        if (submissions.hasReplacement(original.id())) throw ApiException.conflict("该记录已有有效重评");
        reserveCapacity(original.studentId());
        long id = submissions.enqueue(row.id(), version, original.studentId(), Kind.FORMAL,
                original.sourceCode(), original.id(), reason, actor.id());
        idempotency.save(request, id);
        audit.record(actor.id(), "LAB_REJUDGE_QUEUED", "LAB_SUBMISSION", Long.toString(id),
                "原提交 " + submissionId + "，目标版本 " + version);
        return view(submissions.find(id), true);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Submission detail(long id) {
        var actor = CurrentUser.get();
        var row = requireSubmission(id);
        if ("STUDENT".equals(actor.role()) && row.studentId() != actor.id()) throw ApiException.missing();
        var experiment = access.experiment(row.experimentId());
        access.course(experiment.courseId());
        return view(row, true);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public FrozenSubmissionVersion frozenVersion(long id) {
        CurrentUser.get().require("TEACHER");
        var reference = submissions.versionReference(id);
        if (reference == null) throw ApiException.missing();
        var experiment = access.teacherExperiment(reference.experimentId(), false);
        var version = experiments.version(reference.experimentVersionId());
        if (version == null || version.experimentId() != experiment.id() || version.publishedAt() == null) {
            throw ApiException.missing();
        }
        var visibility = reference.kind() == Kind.SAMPLE ? Visibility.PUBLIC : Visibility.HIDDEN;
        var cases = experiments.cases(version.id(), false, visibility).stream()
                .map(row -> new FrozenCase(Long.toString(row.id()), row.caseNumber(), row.visibility(),
                        row.stdin(), row.expectedOutput()))
                .toList();
        return new FrozenSubmissionVersion(Long.toString(id), Long.toString(experiment.id()), Long.toString(version.id()),
                version.versionNo(), reference.kind(), version.title(), version.description(), version.inputDescription(),
                version.outputDescription(), version.opensAt(), version.closesAt(), version.publishedAt(),
                version.timeLimitMs(), version.memoryLimitMiB(), version.language(), version.comparatorVersion(), cases);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResult<Submission> mine(long id, Kind kind, int page, int size) {
        var student = CurrentUser.get().id();
        access.studentExperiment(id);
        if (!submissions.wasRecipient(id, student)) throw ApiException.missing();
        return history(id, student, kind, page, size);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResult<Submission> teacherHistory(long id, Long student, int page, int size) {
        access.teacherExperiment(id, false);
        return history(id, student, null, page, size);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResult<Grade> grades(long id, int page, int size) {
        access.teacherExperiment(id, false);
        int offset = PageResult.offset(page, size);
        return new PageResult<>(submissions.grades(id, size, offset), submissions.gradeCount(id), page, size);
    }

    private PageResult<Submission> history(long id, Long student, Kind kind, int page, int size) {
        int offset = PageResult.offset(page, size);
        var rows = submissions.history(id, student, kind, size, offset).stream().map(row -> view(row, false)).toList();
        return new PageResult<>(rows, submissions.count(id, student, kind), page, size);
    }

    private void reserveCapacity(long student) {
        if (!runner.configured()) throw new ApiException(503, "JUDGE_UNAVAILABLE", "评测代理尚未启用");
        submissions.lockGate();
        if (submissions.inflight(student)) {
            throw new ApiException(429, "JUDGE_INFLIGHT", "请等待上一条评测结束");
        }
        if (submissions.queuedCount() >= 20) {
            throw new ApiException(429, "JUDGE_QUEUE_FULL", "评测队列已满，请稍后重试");
        }
    }

    private static boolean sourceWhitespace(int codePoint) {
        return Character.isWhitespace(codePoint) || Character.isSpaceChar(codePoint) || codePoint == 0x85;
    }

    private Row requireSubmission(long id) {
        var row = submissions.find(id);
        if (row == null) throw ApiException.missing();
        return row;
    }

    private Submission view(Row row, boolean detail) {
        boolean terminal = switch (row.status()) {
            case COMPLETED, CANCELLED, INFRA_FAILED -> true;
            default -> false;
        };
        return new Submission(Long.toString(row.id()), Long.toString(row.experimentId()),
                Long.toString(row.experimentVersionId()), Long.toString(row.studentId()), row.studentName(),
                row.studentNo(), row.kind(), row.status(), row.verdict(), row.score(), row.createdAt(),
                row.finishedAt(), row.compileMessage(), row.runTimeMs(), row.peakMemoryKiB(),
                detail && row.status() == Status.COMPLETED ? submissions.results(row.id()) : List.of(),
                detail ? row.sourceCode() : null, row.rejudgedFromId() == null ? null : row.rejudgedFromId().toString(),
                "TEACHER".equals(CurrentUser.get().role()) ? row.rejudgeReason() : null,
                terminal ? null : row.runnerIssue() == null ? 1500 : 5000, statusMessage(row.runnerIssue()));
    }

    private static String statusMessage(RunnerPort.Issue issue) {
        if (issue == null) return null;
        return switch (issue) {
            case UNAVAILABLE -> "与评测服务的连接暂不可用，任务已保留，等待重连";
            case REJECTED -> "评测服务拒绝了本次通信，任务等待管理员排查";
            case MISSING_JOB -> "评测服务暂无法确认此任务的状态，任务等待管理员核对";
        };
    }
}
