package org.courseplatform.exam.domain;

import static org.courseplatform.exam.api.ExamQuestionSource.Type.*;
import static org.courseplatform.exam.domain.ExamModels.GradingRule.*;
import static org.junit.jupiter.api.Assertions.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.courseplatform.exam.api.ExamQuestionSource.Answer;
import org.courseplatform.exam.api.ExamQuestionSource.Option;
import org.courseplatform.exam.domain.ExamModels.QuestionPick;
import org.courseplatform.exam.domain.ExamModels.Snapshot;
import org.courseplatform.platform.web.ApiException;
import org.junit.jupiter.api.Test;

class ExamRulesTest {
    private static final Instant OPENS = Instant.parse("2027-01-02T06:00:00Z");
    private static final Instant ENDS = Instant.parse("2027-01-02T06:10:00Z");
    private static final BigDecimal POINTS = new BigDecimal("25.00");
    private static final Snapshot CHOICE = new Snapshot(MULTIPLE_CHOICE, "Question",
        List.of(new Option("a", "A"), new Option("b", "B"), new Option("c", "C")),
        choice("a", "c"), "", EXACT_MATCH_V1);

    @Test void durationAndWindowAreBothRequired() {
        assertDoesNotThrow(() -> ExamRules.validateWindow(OPENS, ENDS, 10));
        assertThrows(ApiException.class, () -> ExamRules.validateWindow(OPENS, OPENS, 1));
        assertThrows(ApiException.class, () -> ExamRules.validateWindow(OPENS, ENDS, 0));
        assertThrows(ApiException.class, () -> ExamRules.validateWindow(OPENS, ENDS, 11));
        assertEquals(OPENS.plusSeconds(120), ExamRules.deadline(OPENS, ENDS, 2));
        assertEquals(ENDS, ExamRules.deadline(OPENS.plusSeconds(480), ENDS, 10));
    }

    @Test void eightyAndTwentyAreValidButEmptyOrNinetyNineAreNot() {
        assertDoesNotThrow(() -> ExamRules.validateTotal(List.of(
            new QuestionPick("1", new BigDecimal("20.00")), new QuestionPick("2", new BigDecimal("80")))));
        assertThrows(ApiException.class, () -> ExamRules.validateTotal(List.of()));
        assertThrows(ApiException.class, () -> ExamRules.validateTotal(List.of(new QuestionPick("1", new BigDecimal("99")))));
    }

    @Test void multipleChoiceMustExactlyMatchByOptionIdentifier() {
        var reordered = choice("c", "a");
        ExamRules.validateAnswer(CHOICE, reordered);
        assertEquals(POINTS, ExamRules.automaticScore(CHOICE, reordered, POINTS));
        assertEquals(BigDecimal.ZERO, ExamRules.automaticScore(CHOICE, choice("a"), POINTS));
        assertEquals(BigDecimal.ZERO, ExamRules.automaticScore(CHOICE, null, POINTS));
        assertThrows(ApiException.class, () -> ExamRules.validateAnswer(CHOICE, choice("a", "a")));
        assertThrows(ApiException.class, () -> ExamRules.validateAnswer(CHOICE, choice("other")));
        assertThrows(ApiException.class, () -> ExamRules.validateAnswer(CHOICE, new Answer(null, false, null)));
    }

    @Test void falseIsAnAnswerAndShortAnswerRequiresManualGrading() {
        var falseValue = new Answer(null, false, null);
        var truth = new Snapshot(TRUE_FALSE, "Question", List.of(), falseValue, "", EXACT_MATCH_V1);
        ExamRules.validateAnswer(truth, falseValue);
        assertEquals(POINTS, ExamRules.automaticScore(truth, falseValue, POINTS));

        var manual = new Snapshot(SHORT_ANSWER, "Question", List.of(), new Answer(null, null, "Reference"), "", MANUAL_V1);
        assertNull(ExamRules.automaticScore(manual, null, POINTS));
        assertNull(ExamRules.automaticScore(manual, new Answer(null, null, "Reference"), POINTS));
        assertThrows(ApiException.class, () -> ExamRules.validateAnswer(manual, new Answer(null, null, "X".repeat(4001))));
    }

    private static Answer choice(String... ids) {
        return new Answer(List.of(ids), null, null);
    }
}
