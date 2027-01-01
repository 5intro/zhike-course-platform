package org.courseplatform.question.domain;

public final class QuestionView {
    private QuestionView() {}

    public record TypeName(String typeCode, String displayName) {}
    public record Summary(String id, String typeCode, String difficulty, String stem, int version) {}
    public record Detail(String id, String typeCode, String difficulty, String stem, int version,
                         String explanation, QuestionInput.Content content) {}
}
