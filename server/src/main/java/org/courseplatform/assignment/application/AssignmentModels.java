package org.courseplatform.assignment.application;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import jakarta.validation.constraints.*;

public final class AssignmentModels {
    private AssignmentModels() {}

    public record DraftInput(
        @Min(0) int expectedVersion,
        @NotBlank @Size(max = 120) String title,
        @NotBlank @Size(max = 8000) String requirements,
        @NotNull OffsetDateTime opensAt,
        @NotNull OffsetDateTime dueAt,
        @NotNull @Size(max = 100) List<@NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String> classIds,
        @NotNull @Size(max = 100) List<@NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String> knowledgeIds,
        @NotNull @Size(max = 500) String reason
    ) {}

    public record PublishInput(@Positive int expectedVersion) {}

    public record SubmitInput(
        @Positive int assignmentVersionNo,
        @NotNull UUID requestKey,
        @NotBlank @Size(max = 16000) String body
    ) {}

    public record Summary(String id, String title, String status, OffsetDateTime opensAt, OffsetDateTime dueAt) {}

    public record Version(int versionNo, String title, String requirements, OffsetDateTime opensAt, OffsetDateTime dueAt,
                          String reason, OffsetDateTime createdAt, OffsetDateTime publishedAt) {}

    public record DraftView(String id, Version draft, Integer publishedVersion, String status, boolean canEdit,
                            List<String> classIds, List<String> knowledgeIds, long recipientCount, long submittedCount) {}

    public record LearnerView(String id, int versionNo, String title, String requirements, OffsetDateTime opensAt,
                              OffsetDateTime dueAt, String status, boolean canSubmit) {}

    public record Submission(int submissionNo, int assignmentVersionNo, String body, OffsetDateTime submittedAt) {}
}
