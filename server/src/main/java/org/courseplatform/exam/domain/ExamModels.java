package org.courseplatform.exam.domain;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.courseplatform.exam.api.ExamQuestionSource.Answer;
import org.courseplatform.exam.api.ExamQuestionSource.Option;
import org.courseplatform.exam.api.ExamQuestionSource.Type;

public final class ExamModels {
    private ExamModels() {}

    public enum Status { DRAFT, PUBLISHED, RESULTS_PUBLISHED }
    public enum StudentState { NOT_STARTED, IN_PROGRESS, SUBMITTED, ABSENT }
    public enum AttemptStatus { IN_PROGRESS, SUBMITTED }
    public enum SubmitReason { MANUAL, TIMEOUT }
    public enum GradingRule { EXACT_MATCH_V1, MANUAL_V1 }

    public record QuestionPick(@NotNull @Pattern(regexp = "[1-9][0-9]{0,18}") String questionId,
                               @NotNull @DecimalMin("0.01") @DecimalMax("100") @Digits(integer = 3, fraction = 2)
                               BigDecimal points) {}
    public record DraftInput(@NotNull @Pattern(regexp = "[1-9][0-9]{0,18}") String courseId,
                             @NotBlank @Size(max = 120) String title,
                             @NotEmpty @Size(max = 30)
                             List<@NotNull @Pattern(regexp = "[1-9][0-9]{0,18}") String> classIds,
                             @NotNull Instant opensAt, @NotNull Instant endsAt,
                             @NotNull @Min(1) @Max(1440) Integer durationMinutes,
                             @NotNull Boolean showSolutions, @NotNull @Min(0) Integer version,
                             @NotNull @Size(max = 50) List<@NotNull @Valid QuestionPick> questions) {}
    public record QuestionVersion(@NotNull @Pattern(regexp = "[1-9][0-9]{0,18}") String questionId,
                                  @NotNull @Pattern(regexp = "[1-9][0-9]{0,18}") String versionId) {}
    public record PublishInput(@NotNull @Min(0) Integer version,
                               @NotEmpty @Size(max = 50) List<@NotNull @Valid QuestionVersion> questionVersions) {}
    public record SaveInput(@JsonProperty(required = true) Answer answer, @NotNull @Min(0) Integer version) {}
    public record GradeInput(
            @NotNull @DecimalMin("0") @DecimalMax("100") @Digits(integer = 3, fraction = 2) BigDecimal score,
            @NotBlank @Size(max = 500) String reason) {}

    public record Summary(String id, String courseId, String title, Status status,
                          Instant opensAt, Instant endsAt, int durationMinutes, int version,
                          StudentState studentState, String attemptId, boolean showSolutions,
                          Instant serverTime) {}
    public record Detail(Summary exam, List<String> classIds, List<QuestionPick> questions) {}
    public record Snapshot(Type type, String stem, List<Option> options, Answer answerKey,
                           String explanation, GradingRule gradingRule) {}
    public record PaperQuestion(String id, String questionId, String versionId, Type type, String stem,
                                BigDecimal points, List<Option> options, Answer answerKey, String explanation) {}
    public record StudentQuestion(String id, Type type, String stem, BigDecimal points, List<Option> options) {}
    public record SavedAnswer(String questionId, Answer answer, int version, Instant savedAt) {}
    public record AttemptView(String id, String examId, AttemptStatus status, Instant startedAt, Instant deadlineAt,
                              Instant submittedAt, Instant serverTime, List<StudentQuestion> questions,
                              List<SavedAnswer> answers, SubmitReason submitReason) {}
    public record GradingSummary(String id, String studentId, String studentName, String studentNo,
                                 AttemptStatus status, Instant startedAt, Instant submittedAt, BigDecimal totalScore) {}
    public record ScoredQuestion(PaperQuestion question, Answer answer, BigDecimal score) {}
    public record GradingView(GradingSummary attempt, List<ScoredQuestion> questions) {}
    public record Result(StudentState attendance, BigDecimal totalScore, List<ScoredQuestion> questions) {}
    public record Bucket(String label, long count) {}
    public record Statistics(long expected, long participated, long absent, long inProgress,
                             long pending, long graded, BigDecimal average, BigDecimal passRate,
                             List<Bucket> distribution) {}
}
