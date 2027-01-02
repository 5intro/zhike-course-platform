package org.courseplatform.experiment.application;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

public final class ExperimentModels {
    private ExperimentModels() {}

    public enum Visibility { PUBLIC, HIDDEN }
    public enum Kind { SAMPLE, FORMAL }
    public enum Status { QUEUED, COMPILING, RUNNING, COMPLETED, INFRA_FAILED, CANCELLED }
    public enum Verdict { AC, WA, CE, RE, TLE, MLE, OLE }

    public record CaseInput(
            @NotNull @Size(max = 131072) String stdin,
            @NotNull @Size(max = 65536) String expectedOutput,
            @NotNull Visibility visibility) {}

    public record Edit(
            @NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String courseId,
            @NotBlank @Size(max = 120) String title,
            @NotBlank @Size(max = 12000) String description,
            @NotBlank @Size(max = 4000) String inputDescription,
            @NotBlank @Size(max = 4000) String outputDescription,
            @NotNull OffsetDateTime opensAt,
            @NotNull OffsetDateTime closesAt,
            @NotNull @Min(50) @Max(5000) Integer timeLimitMs,
            @NotNull @Min(16) @Max(128) Integer memoryLimitMiB,
            @NotNull @Size(min = 1, max = 50) List<@NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String> classIds,
            @NotNull @Size(max = 50) List<@NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String> knowledgePointIds,
            @NotNull @Size(max = 10) List<@NotNull @Valid CaseInput> cases,
            @Min(0) Integer version) {}

    public record Publish(@NotNull @Min(0) Integer version) {}

    public record Send(
            @NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String experimentVersionId,
            @NotBlank @Pattern(regexp = "c") String language,
            @NotBlank @Size(max = 65536) String sourceCode) {}

    public record Rejudge(
            @NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String experimentVersionId,
            @NotBlank @Size(max = 500) String reason) {}

    public record Summary(String id, String courseId, String title, String status, boolean hasDraft, int version,
                          String experimentVersionId, String publishedVersionId, OffsetDateTime opensAt,
                          OffsetDateTime closesAt, OffsetDateTime serverTime, BigDecimal highestScore) {}

    public record CaseView(String id, String stdin, String expectedOutput, Visibility visibility) {}

    public record FrozenCase(String id, int caseNumber, Visibility visibility, String stdin, String expectedOutput) {}

    public record FrozenSubmissionVersion(String submissionId, String experimentId, String experimentVersionId,
                                          int versionNo, Kind kind, String title, String description,
                                          String inputDescription, String outputDescription,
                                          OffsetDateTime opensAt, OffsetDateTime closesAt, OffsetDateTime publishedAt,
                                          int timeLimitMs, int memoryLimitMiB, String language, String comparatorVersion,
                                          List<FrozenCase> cases) {}

    public record Detail(String id, String courseId, String title, String status, boolean hasDraft, int version,
                         String experimentVersionId, String publishedVersionId, OffsetDateTime opensAt,
                         OffsetDateTime closesAt, OffsetDateTime serverTime, BigDecimal highestScore,
                         String description, String inputDescription, String outputDescription,
                         int timeLimitMs, int memoryLimitMiB, List<String> classIds, List<String> knowledgePointIds,
                         List<CaseView> cases, boolean acceptingSubmissions, boolean judgeAvailable) {}

    public record CaseResult(String caseId, int caseNumber, Verdict verdict, Integer runTimeMs,
                             Integer peakMemoryKiB, String stdout, String stderr) {}

    public record Submission(String id, String experimentId, String experimentVersionId, String studentId,
                             String studentName, String studentNo, Kind kind, Status status, Verdict verdict,
                             BigDecimal score, OffsetDateTime createdAt, OffsetDateTime finishedAt,
                             String compileMessage, Integer runTimeMs, Integer peakMemoryKiB,
                             List<CaseResult> caseResults, String sourceCode, String rejudgedFromId,
                             String rejudgeReason, Integer pollAfterMs, String statusMessage) {}

    public record Grade(String studentId, String studentName, String studentNo, BigDecimal highestScore,
                        BigDecimal latestScore, long submissionCount) {}
}
