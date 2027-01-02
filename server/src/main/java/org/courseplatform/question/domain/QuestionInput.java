package org.courseplatform.question.domain;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

public record QuestionInput(long courseId, Type typeCode, Difficulty difficulty, String stem,
                            String explanation, Content content) {
    public enum Type { SINGLE_CHOICE, MULTI_CHOICE, TRUE_FALSE, SHORT_ANSWER }
    public enum Difficulty { EASY, MEDIUM, HARD }
    public record Option(String id, String text) {}
    public record Content(@JsonInclude(JsonInclude.Include.NON_NULL) List<Option> options, Object answer) {}

    public static class Invalid extends RuntimeException {
        public final String field;

        public Invalid(String field, String message) {
            super(message);
            this.field = field;
        }
    }

    public static QuestionInput parse(Map<String, Object> body) {
        if (!Set.of("courseId", "typeCode", "difficulty", "stem", "explanation", "options", "answer")
                .containsAll(body.keySet())) {
            throw new Invalid("body", "试题包含未支持的字段");
        }
        long course = courseId(body.get("courseId"));
        Type type = type(body.get("typeCode"));
        Difficulty difficulty = difficulty(body.get("difficulty"));
        String stem = text(body.get("stem"), "stem", 4000, false);
        String explanation = text(body.getOrDefault("explanation", ""), "explanation", 4000, true);
        return new QuestionInput(course, type, difficulty, stem, explanation, parseContent(type, body));
    }

    public static Content parseContent(Type type, Map<String, Object> body) {
        Object answer = body.get("answer");
        if (type == Type.SINGLE_CHOICE || type == Type.MULTI_CHOICE) {
            return choice(type, body.get("options"), answer);
        }
        if (body.containsKey("options")) {
            throw new Invalid("options", "判断题和简答题不能包含选项");
        }
        if (type == Type.TRUE_FALSE && !(answer instanceof Boolean)) {
            throw new Invalid("answer", "判断题答案必须是布尔值");
        }
        if (type == Type.SHORT_ANSWER) {
            answer = text(answer, "answer", 4000, false);
        }
        return new Content(null, answer);
    }

    private static Content choice(Type type, Object input, Object answer) {
        if (!(input instanceof List<?> entries) || entries.size() < 2 || entries.size() > 26) {
            throw new Invalid("options", "请填写 2 至 26 个选项");
        }
        var ids = new LinkedHashSet<String>();
        var options = new ArrayList<Option>();
        for (var entry : entries) {
            if (!(entry instanceof Map<?, ?> option) || !option.keySet().equals(Set.of("id", "text"))) {
                throw new Invalid("options", "每个选项需要编号和内容");
            }
            String id = text(option.get("id"), "options", 32, false);
            if (!ids.add(id)) {
                throw new Invalid("options", "选项编号不能重复");
            }
            options.add(new Option(id, text(option.get("text"), "options", 500, false)));
        }
        if (!(answer instanceof List<?> selected) || selected.isEmpty()
                || (type == Type.SINGLE_CHOICE && selected.size() != 1)) {
            throw new Invalid("answer", type == Type.SINGLE_CHOICE ? "单选题必须选择一个答案" : "请至少选择一个答案");
        }
        var correct = new LinkedHashSet<String>();
        for (var value : selected) {
            if (!(value instanceof String id) || !ids.contains(id)) {
                throw new Invalid("answer", "答案必须引用已有选项编号");
            }
            correct.add(id);
        }
        return new Content(List.copyOf(options), List.copyOf(correct));
    }

    static long courseId(Object value) {
        if (value instanceof String id && id.matches("[1-9][0-9]{0,18}")) {
            try {
                return Long.parseLong(id);
            } catch (NumberFormatException ignored) {
                // The decimal string exceeds the database bigint range.
            }
        }
        throw new Invalid("courseId", "课程编号无效");
    }

    public static Type type(Object value) {
        if (value instanceof String code) {
            for (var type : Type.values()) {
                if (type.name().equals(code)) return type;
            }
        }
        throw new Invalid("typeCode", "请选择支持的题型");
    }

    public static Difficulty difficulty(Object value) {
        if (value instanceof String code) {
            for (var difficulty : Difficulty.values()) {
                if (difficulty.name().equals(code)) return difficulty;
            }
        }
        throw new Invalid("difficulty", "请选择简单、中等或困难");
    }

    public static String text(Object value, String field, int limit, boolean optional) {
        if (!(value instanceof String raw) || raw.indexOf(0) >= 0 || !StandardCharsets.UTF_8.newEncoder().canEncode(raw)) {
            throw new Invalid(field, "请输入有效文本");
        }
        String result = raw.strip();
        if ((!optional && result.isEmpty()) || result.length() > limit) {
            throw new Invalid(field, "内容" + (optional ? "" : "不能为空且") + "最多 " + limit + " 个字符");
        }
        return result;
    }
}
