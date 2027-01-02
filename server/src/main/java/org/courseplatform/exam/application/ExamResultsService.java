package org.courseplatform.exam.application;

import static org.courseplatform.exam.domain.ExamModels.*;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.courseplatform.exam.domain.ExamRules;
import org.courseplatform.exam.infrastructure.ExamAttemptMapper;
import org.courseplatform.exam.infrastructure.ExamAttemptMapper.AnswerRow;
import org.courseplatform.exam.infrastructure.ExamAttemptMapper.RosterRow;
import org.courseplatform.exam.infrastructure.ExamMapper;
import org.courseplatform.exam.infrastructure.ExamMapper.ExamRow;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ExamResultsService {
    private final ExamMapper exams;
    private final ExamAttemptMapper attempts;
    private final ExamAccess access;
    private final ExamService examService;
    private final ExamPaper paper;
    private final AuditLog audit;
    private final Clock clock;
    private final ExamRequests requests;

    ExamResultsService(ExamMapper exams, ExamAttemptMapper attempts, ExamAccess access, ExamService examService,
                       ExamPaper paper, AuditLog audit, Clock clock, ExamRequests requests) {
        this.exams = exams;
        this.attempts = attempts;
        this.access = access;
        this.examService = examService;
        this.paper = paper;
        this.audit = audit;
        this.clock = clock;
        this.requests = requests;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResult<GradingSummary> list(long examId, int page, int size) {
        access.teacher(examId);
        int offset = PageResult.offset(page, size);
        return new PageResult<>(attempts.roster(examId, size, offset).stream().map(this::summary).toList(),
            attempts.attemptCount(examId), page, size);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public GradingView detail(long examId, long attemptId) {
        access.teacher(examId);
        var row = attempts.graderSummary(examId, attemptId);
        if (row == null) throw ApiException.missing();
        requireSubmitted(row.submittedAt());
        return new GradingView(summary(row), questions(examId, attemptId, true));
    }

    @Transactional
    public GradingView grade(long examId, long attemptId, long questionId, GradeInput grade) {
        var exam = lockWritableExam(examId);
        if (exam.resultsPublishedAt() != null) throw ApiException.conflict("成绩发布后不可修改");
        var attempt = attempts.lockForGrading(attemptId, examId);
        if (attempt == null) throw ApiException.missing();
        requireSubmitted(attempt.submittedAt());
        var question = exams.question(examId, questionId);
        if (question == null) throw ApiException.missing();
        if (paper.snapshot(question).gradingRule() != GradingRule.MANUAL_V1) {
            throw ApiException.invalid("仅主观题支持人工评分");
        }
        if (grade.score().compareTo(question.points()) > 0 || !ExamRules.validText(grade.reason(), 500)
            || grade.reason().isBlank()) throw ApiException.invalid("请在题目分值范围内评分并填写评分依据");
        var prior = attempts.answers(attemptId).stream().filter(row -> row.questionId() == questionId)
            .findFirst().orElseThrow().score();
        if (prior != null && prior.compareTo(grade.score()) == 0) return detail(examId, attemptId);
        long grader = CurrentUser.get().id();
        attempts.setScore(examId, attemptId, questionId, grade.score());
        attempts.addRevision(attemptId, questionId, grader, prior, grade.score(), grade.reason().strip(), now());
        attempts.updateTotal(attemptId, attempts.summedScore(attemptId));
        audit.record(grader, "EXAM_ANSWER_GRADED", "EXAM_ATTEMPT", Long.toString(attemptId), "主观题评分已记录");
        return detail(examId, attemptId);
    }

    @Transactional
    public Detail publish(long examId, String key) {
        var exam = lockWritableExam(examId);
        return requests.execute("RESULTS:" + examId, key, null, () -> publishResults(exam));
    }

    private Detail publishResults(ExamRow exam) {
        long examId = exam.id();
        if (exam.resultsPublishedAt() != null) return examService.teacherDetail(exam);
        var now = now();
        if (exam.publishedAt() == null || now.isBefore(exam.endsAt())) {
            throw ApiException.conflict("考试结束后才能发布成绩");
        }
        if (attempts.hasUnfinished(examId)) throw ApiException.conflict("仍有答卷等待封存或阅卷");
        exams.publishResults(examId, now);
        audit.record(CurrentUser.get().id(), "EXAM_RESULTS_PUBLISHED", "EXAM", Long.toString(examId), "发布考试成绩");
        return examService.teacherDetail(exams.get(examId));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Result ownResult(long examId) {
        var actor = CurrentUser.get();
        var exam = access.student(examId, actor.id());
        if (exam.resultsPublishedAt() == null || now().isBefore(exam.endsAt())) {
            throw ApiException.conflict("考试成绩尚未发布");
        }
        var attempt = attempts.find(examId, actor.id());
        if (attempt == null) return new Result(StudentState.ABSENT, null, List.of());
        return new Result(StudentState.SUBMITTED, attempt.totalScore(), questions(examId, attempt.id(), exam.showSolutions()));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Statistics statistics(long examId) {
        var exam = access.teacher(examId);
        var counts = attempts.counts(examId);
        long absent = exam.publishedAt() != null && !now().isBefore(exam.endsAt())
            ? counts.expected() - counts.participated() : 0;
        return new Statistics(counts.expected(), counts.participated(), absent, counts.inProgress(), counts.pending(),
            counts.graded(), counts.average(), counts.passRate(),
            List.of(new Bucket("<60", counts.under60()), new Bucket("60–69.99", counts.under70()),
                new Bucket("70–79.99", counts.under80()), new Bucket("80–89.99", counts.under90()),
                new Bucket("90–100", counts.atLeast90())));
    }

    private ExamRow lockWritableExam(long examId) {
        var exam = access.get(examId);
        access.writableCourse(exam.courseId());
        return exams.lock(examId);
    }

    private GradingSummary summary(RosterRow row) {
        return new GradingSummary(row.id().toString(), Long.toString(row.studentId()), row.studentName(), row.studentNo(),
            row.submittedAt() == null ? AttemptStatus.IN_PROGRESS : AttemptStatus.SUBMITTED,
            row.startedAt(), row.submittedAt(), row.totalScore());
    }

    private List<ScoredQuestion> questions(long examId, long attemptId, boolean reveal) {
        var answers = attempts.answers(attemptId).stream().collect(Collectors.toMap(AnswerRow::questionId, Function.identity()));
        return exams.questions(examId).stream().map(q -> {
            var row = answers.get(q.id());
            return new ScoredQuestion(paper.paper(q, reveal), row == null ? null : paper.answer(row.answer()),
                row == null ? null : row.score());
        }).toList();
    }

    private void requireSubmitted(Instant submittedAt) {
        if (submittedAt == null) throw ApiException.conflict("答卷仍在作答中");
    }

    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
