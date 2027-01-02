package org.courseplatform.exam.application;

import static org.courseplatform.exam.domain.ExamModels.*;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.courseplatform.exam.domain.ExamRules;
import org.courseplatform.exam.infrastructure.ExamAttemptMapper;
import org.courseplatform.exam.infrastructure.ExamAttemptMapper.AnswerRow;
import org.courseplatform.exam.infrastructure.ExamAttemptMapper.AttemptRow;
import org.courseplatform.exam.infrastructure.ExamMapper;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ExamAttemptService {
    private final ExamMapper exams;
    private final ExamAttemptMapper attempts;
    private final ExamPaper paper;
    private final ExamAccess access;
    private final Clock clock;
    private final AuditLog audit;

    ExamAttemptService(ExamMapper exams, ExamAttemptMapper attempts, ExamPaper paper, ExamAccess access,
                       Clock clock, AuditLog audit) {
        this.exams = exams;
        this.attempts = attempts;
        this.paper = paper;
        this.access = access;
        this.clock = clock;
        this.audit = audit;
    }

    @Transactional
    public AttemptView start(long examId) {
        long student = student();
        access.student(examId, student);
        var exam = exams.lock(examId);
        access.student(exam, student);
        var prior = attempts.find(examId, student);
        if (prior != null) return view(sealIfExpired(attempts.lockOwn(prior.id(), student), now()));
        Instant now = now();
        if (now.isBefore(exam.opensAt()) || !now.isBefore(exam.endsAt())) {
            throw ApiException.conflict("当前不在考试开放时间内");
        }
        long attemptId = attempts.create(examId, student, now,
            ExamRules.deadline(now, exam.endsAt(), exam.durationMinutes()));
        audit.record(student, "EXAM_ATTEMPT_STARTED", "EXAM_ATTEMPT", Long.toString(attemptId), "开始考试");
        return view(attempts.get(attemptId));
    }

    @Transactional
    public AttemptView detail(long id) {
        return view(sealIfExpired(lockOwn(id), now()));
    }

    @Transactional
    public SavedAnswer save(long id, long questionId, SaveInput input) {
        var attempt = lockOwn(id);
        if (attempt.submittedAt() != null) throw ApiException.conflict("交卷后不能修改答案");
        var question = exams.question(attempt.examId(), questionId);
        if (question == null) throw ApiException.missing();
        ExamRules.validateAnswer(paper.snapshot(question), input.answer());
        String encoded = paper.encode(input.answer());
        Instant now = now();
        if (!now.isBefore(attempt.deadlineAt())) throw ApiException.conflict("考试已截止，不能保存答案");
        int version = input.version();
        int changed = version == 0
            ? attempts.insertAnswer(attempt.examId(), id, questionId, encoded, now)
            : attempts.updateAnswer(id, questionId, encoded, version, now);
        if (changed != 1) throw ApiException.conflict("答案已在其他页面更新，请刷新并核对");
        return new SavedAnswer(Long.toString(questionId), input.answer(), version + 1, now);
    }

    @Transactional
    public AttemptView submit(long id) {
        var attempt = lockOwn(id);
        if (attempt.submittedAt() == null) {
            Instant now = now();
            attempt = now.isBefore(attempt.deadlineAt())
                ? seal(attempt, now, SubmitReason.MANUAL)
                : seal(attempt, attempt.deadlineAt(), SubmitReason.TIMEOUT);
        }
        return view(attempt);
    }

    @Transactional(readOnly = true)
    public List<Long> expiredIds() {
        return attempts.expiredIds(now());
    }

    @Transactional
    public void sealExpired(long id) {
        var attempt = attempts.lockExpired(id);
        if (attempt != null) sealIfExpired(attempt, now());
    }

    private long student() {
        var actor = CurrentUser.get();
        actor.require("STUDENT");
        return actor.id();
    }

    private AttemptRow lockOwn(long id) {
        long student = student();
        var row = attempts.lockOwn(id, student);
        if (row == null) throw ApiException.missing();
        access.student(row.examId(), student);
        return row;
    }

    private AttemptRow sealIfExpired(AttemptRow attempt, Instant now) {
        if (attempt.submittedAt() == null && !now.isBefore(attempt.deadlineAt())) {
            return seal(attempt, attempt.deadlineAt(), SubmitReason.TIMEOUT);
        }
        return attempt;
    }

    private AttemptRow seal(AttemptRow attempt, Instant submitted, SubmitReason reason) {
        var savedAnswers = attempts.answers(attempt.id()).stream()
            .collect(Collectors.toMap(AnswerRow::questionId, Function.identity()));
        BigDecimal total = BigDecimal.ZERO;
        boolean pending = false;
        for (var question : exams.questions(attempt.examId())) {
            var row = savedAnswers.get(question.id());
            var score = ExamRules.automaticScore(paper.snapshot(question),
                row == null ? null : paper.answer(row.answer()), question.points());
            attempts.setScore(attempt.examId(), attempt.id(), question.id(), score);
            if (score == null) pending = true;
            else total = total.add(score);
        }
        if (attempts.seal(attempt.id(), submitted, reason, pending ? null : total) != 1) {
            throw new IllegalStateException("Unable to seal a locked attempt");
        }
        audit.record(attempt.studentId(), "EXAM_ATTEMPT_SEALED", "EXAM_ATTEMPT",
            Long.toString(attempt.id()), "封存原因 " + reason.name());
        return attempts.get(attempt.id());
    }

    private AttemptView view(AttemptRow attempt) {
        var questions = exams.questions(attempt.examId()).stream().map(paper::student).toList();
        var answers = attempts.answers(attempt.id()).stream().filter(row -> row.version() > 0)
            .map(row -> new SavedAnswer(Long.toString(row.questionId()), paper.answer(row.answer()), row.version(), row.savedAt()))
            .toList();
        var status = attempt.submittedAt() == null ? AttemptStatus.IN_PROGRESS : AttemptStatus.SUBMITTED;
        return new AttemptView(Long.toString(attempt.id()), Long.toString(attempt.examId()), status, attempt.startedAt(),
            attempt.deadlineAt(), attempt.submittedAt(), now(), questions, answers, attempt.submitReason());
    }

    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }
}
