package org.courseplatform.question.domain;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class QuestionInputTest {
    private static final List<Map<String, String>> OPTIONS = List.of(
            Map.of("id", "A", "text", "甲"), Map.of("id", "B", "text", "乙"));

    private final Map<String, Object> body = new HashMap<>(Map.of(
            "courseId", "42", "difficulty", "EASY", "stem", "  题干  ", "typeCode", "SINGLE_CHOICE",
            "options", OPTIONS, "answer", List.of("A")));

    private void invalid(String field) {
        var e = assertThrows(QuestionInput.Invalid.class, () -> QuestionInput.parse(body));
        assertEquals(field, e.field);
    }

    @Test void singleAcceptsExactlyOneExistingId() {
        var input = QuestionInput.parse(body);
        assertEquals("题干", input.stem());
        assertEquals(List.of("A"), input.content().answer());
        for (var answer : List.of(List.of(), List.of("A", "B"), List.of("A", "A"), List.of("C"), List.of(1))) {
            body.put("answer", answer);
            invalid("answer");
        }
    }

    @Test void multiDeduplicatesOnlyAfterCheckingMembership() {
        body.put("typeCode", "MULTI_CHOICE");
        body.put("answer", List.of("B", "A", "B"));
        assertEquals(List.of("B", "A"), QuestionInput.parse(body).content().answer());
        body.put("answer", List.of("A", "C", "C"));
        invalid("answer");
        body.put("answer", List.of());
        invalid("answer");
    }

    @Test void duplicateAndEmptyOptionsAreRejected() {
        body.put("options", List.of(OPTIONS.getFirst(), Map.of("id", " A ", "text", "不同")));
        invalid("options");
        body.put("options", List.of(OPTIONS.getFirst(), Map.of("id", "B", "text", "  ")));
        invalid("options");
        body.put("options", List.of(OPTIONS.getFirst()));
        invalid("options");
    }

    @Test void booleanRejectsCoercionAndOptions() {
        body.put("typeCode", "TRUE_FALSE");
        body.remove("options");
        for (boolean answer : List.of(true, false)) {
            body.put("answer", answer);
            assertEquals(answer, QuestionInput.parse(body).content().answer());
        }
        for (var answer : List.of("true", "false", "任意", 0, 1)) {
            body.put("answer", answer);
            invalid("answer");
        }
        body.put("answer", false);
        body.put("options", List.of());
        invalid("options");
    }

    @Test void shortAnswerHasOnlyReferenceText() {
        body.put("typeCode", "SHORT_ANSWER");
        body.remove("options");
        body.put("answer", "  答案  ");
        var content = QuestionInput.parse(body).content();
        assertEquals("答案", content.answer());
        assertNull(content.options());
        body.put("options", OPTIONS);
        invalid("options");
        body.remove("options");
        body.put("answer", "  ");
        invalid("answer");
    }

    @Test void rejectsUnknownCodesAndInvalidMetadata() {
        body.put("typeCode", "CUSTOM");
        invalid("typeCode");
        body.put("typeCode", "SINGLE_CHOICE");
        body.put("difficulty", "UNKNOWN");
        invalid("difficulty");
        body.put("difficulty", "MEDIUM");
        body.put("courseId", 42);
        invalid("courseId");
        body.put("courseId", "9999999999999999999");
        invalid("courseId");
        body.put("courseId", "42");
        body.put("stem", "a\0b");
        invalid("stem");
        body.put("stem", "题干");
        body.put("version", 2);
        invalid("body");
    }
}
