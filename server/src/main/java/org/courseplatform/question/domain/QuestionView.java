package org.courseplatform.question.domain;

import org.courseplatform.question.domain.QuestionState.Status;

public final class QuestionView {
    private QuestionView() {}

    public record TypeName(String typeCode, String displayName) {}
    public record Summary(String id, String typeCode, String difficulty, String stem, int version, Status status) {}
    public record Detail(String id, String typeCode, String difficulty, String stem, int version,
                         Status status, String explanation, QuestionInput.Content content) {}
}
