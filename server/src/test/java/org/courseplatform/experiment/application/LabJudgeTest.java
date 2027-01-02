package org.courseplatform.experiment.application;

import org.courseplatform.experiment.infrastructure.ExperimentMapper.TestCase;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.courseplatform.experiment.application.ExperimentModels.Kind.*;
import static org.courseplatform.experiment.application.ExperimentModels.Visibility.*;
import static org.courseplatform.experiment.application.ExperimentModels.Verdict.*;
import static org.courseplatform.experiment.application.RunnerPort.JobStatus.COMPLETED;
import static org.courseplatform.experiment.application.RunnerPort.Outcome.OK;
import static org.junit.jupiter.api.Assertions.*;

class LabJudgeTest {
    private static TestCase hidden(long id, String expected) {
        return new TestCase(id, (int) id, HIDDEN, "private", expected);
    }

    private static RunnerPort.CaseFact fact(long id, String actual) {
        return new RunnerPort.CaseFact(Long.toString(id), OK, actual, "raw diagnostics", 7, 100);
    }

    @Test
    void comparesExactOutputAndRedactsHiddenStreams() {
        var expected = List.of(hidden(1, "x\n"), hidden(2, "x"), hidden(3, "x\n\n"));
        var facts = List.of(fact(3, "x\n"), fact(1, "x\r\n"), fact(2, "x "));
        var grade = LabJudge.grade(FORMAL, expected, new RunnerPort.Result(COMPLETED, null, null, facts));
        assertEquals(new BigDecimal("33.33"), grade.score());
        assertEquals(WA, grade.verdict());
        assertEquals(List.of(AC, WA, WA), grade.cases().stream().map(LabJudge.JudgedCase::verdict).toList());
        assertTrue(grade.cases().stream().allMatch(c -> c.stdout() == null && c.stderr() == null));
        assertEquals(21, grade.runTimeMs());
        assertEquals(100, grade.peakMemoryKiB());
    }

    @Test
    void preservesPublicOutputWithoutScoringSampleRuns() {
        var expected = List.of(new TestCase(1, 1, PUBLIC, "", "x"));
        var grade = LabJudge.grade(SAMPLE, expected,
                new RunnerPort.Result(COMPLETED, null, null, List.of(fact(1, "x\n"))));
        assertNull(grade.score());
        assertEquals(AC, grade.verdict());
        assertEquals("x\n", grade.cases().getFirst().stdout());
    }

    @Test
    void retainsCompilerClassificationWithoutInventingCaseResults() {
        var result = new RunnerPort.Result(COMPLETED, RunnerPort.CompileVerdict.CE,
                "syntax error" + (char) 0, List.of());
        var grade = LabJudge.grade(FORMAL, List.of(hidden(1, "")), result);
        assertEquals(CE, grade.verdict());
        assertEquals(new BigDecimal("0.00"), grade.score());
        assertEquals("syntax error�", grade.compileMessage());
        assertTrue(grade.cases().isEmpty());
        assertNull(grade.runTimeMs());
    }

    @Test
    void rejectsMissingDuplicatedAndUnknownCases() {
        var expected = List.of(hidden(1, ""), hidden(2, ""));
        for (var facts : List.of(List.of(fact(1, "")),
                List.of(fact(1, ""), fact(1, "")), List.of(fact(1, ""), fact(3, "")))) {
            assertThrows(IllegalArgumentException.class,
                    () -> LabJudge.grade(FORMAL, expected, new RunnerPort.Result(COMPLETED, null, null, facts)));
        }
    }
}
