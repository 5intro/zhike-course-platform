package org.courseplatform.question.domain;

import org.courseplatform.platform.web.ApiException;

public record QuestionState(int version, Status status) {
    public enum Status {
        DRAFT, AVAILABLE, DISABLED;

        public static Status parse(Object value, String field) {
            if (value instanceof String name) {
                for (var status : values()) {
                    if (status.name().equals(name)) return status;
                }
            }
            throw new QuestionInput.Invalid(field, "请选择有效的题目状态");
        }
    }

    static QuestionState parse(Object version, Object status) {
        if (!(version instanceof Integer number) || number < 1) {
            throw new QuestionInput.Invalid("expectedVersion", "请输入有效的题目版本");
        }
        return new QuestionState(number, Status.parse(status, "expectedStatus"));
    }

    public void requireCurrent(int currentVersion, Status currentStatus) {
        if (version != currentVersion || status != currentStatus) {
            throw new ApiException(409, "QUESTION_STATE_CHANGED", "题目版本或状态已变化，请刷新后重试");
        }
    }

    public static void requireTransition(Status current, Status target) {
        if (current == Status.DRAFT && target == Status.DISABLED) {
            throw ApiException.conflict("草稿题目须启用后才可停用");
        }
    }
}
