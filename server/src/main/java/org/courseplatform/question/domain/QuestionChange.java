package org.courseplatform.question.domain;

import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import org.courseplatform.question.domain.QuestionState.Status;

public final class QuestionChange {
    private QuestionChange() {}

    public record Revision(QuestionInput input, QuestionState expected) {}
    public record StatusChange(long courseId, QuestionState expected, Status target) {}

    public static Revision revision(Map<String, Object> body) {
        var input = new HashMap<>(body);
        var expected = QuestionState.parse(input.remove("expectedVersion"), input.remove("expectedStatus"));
        return new Revision(QuestionInput.parse(input), expected);
    }

    public static StatusChange status(Map<String, Object> body) {
        if (!body.keySet().equals(Set.of("courseId", "expectedVersion", "expectedStatus", "status"))) {
            throw new QuestionInput.Invalid("body", "请填写课程、当前版本、当前状态和目标状态");
        }
        var expected = QuestionState.parse(body.get("expectedVersion"), body.get("expectedStatus"));
        var target = Status.parse(body.get("status"), "status");
        if (target == Status.DRAFT) {
            throw new QuestionInput.Invalid("status", "目标状态须为可用或停用");
        }
        return new StatusChange(QuestionInput.courseId(body.get("courseId")), expected, target);
    }
}
