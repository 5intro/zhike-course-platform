package org.courseplatform.question.domain;

import com.fasterxml.jackson.annotation.JsonFormat;
import java.time.OffsetDateTime;
import java.util.List;

public final class QuestionHistory {
    private QuestionHistory() {}

    public record Revision(int version, String difficulty,
                           @JsonFormat(shape = JsonFormat.Shape.STRING) OffsetDateTime createdAt) {}

    public record Page(List<Revision> items, long total, int page, int pageSize, int beforeVersion) {}

    public record Detail(String id, String typeCode, String difficulty, String stem, int version,
                         @JsonFormat(shape = JsonFormat.Shape.STRING) OffsetDateTime createdAt,
                         String explanation, QuestionInput.Content content) {}
}
