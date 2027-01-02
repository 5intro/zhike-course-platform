package org.courseplatform.experiment.application;

import org.courseplatform.experiment.application.ExperimentModels.Kind;
import org.courseplatform.experiment.application.ExperimentModels.Verdict;
import org.courseplatform.experiment.infrastructure.ExperimentMapper.TestCase;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

import static org.courseplatform.experiment.application.ExperimentModels.Visibility.PUBLIC;

final class LabJudge {
    record JudgedCase(long caseId, Verdict verdict, Integer runTimeMs, Integer peakMemoryKiB,
                      String stdout, String stderr) {}
    record Judgement(Verdict verdict, BigDecimal score, Integer runTimeMs, Integer peakMemoryKiB,
                     String compileMessage, List<JudgedCase> cases) {}

    private LabJudge() {}

    static Judgement grade(Kind kind, List<TestCase> expected, RunnerPort.Result result) {
        if (result.status() != RunnerPort.JobStatus.COMPLETED || result.cases() == null || expected.isEmpty()) {
            throw new IllegalArgumentException("Incomplete runner result");
        }
        if (result.compileVerdict() != null) {
            if (!result.cases().isEmpty()) throw new IllegalArgumentException("Unexpected results after compiler failure");
            Verdict verdict = Verdict.valueOf(result.compileVerdict().name());
            return new Judgement(verdict, score(kind, 0, expected.size()), null, null,
                    safeDiagnostic(result.compileMessage()), List.of());
        }

        var actual = new HashMap<String, RunnerPort.CaseFact>();
        for (var fact : result.cases()) {
            if (fact == null || fact.caseId() == null || fact.outcome() == null
                    || actual.putIfAbsent(fact.caseId(), fact) != null) {
                throw new IllegalArgumentException("Invalid runner case list");
            }
        }
        if (actual.size() != expected.size()) throw new IllegalArgumentException("Incomplete runner case list");

        var cases = new ArrayList<JudgedCase>(expected.size());
        Verdict overall = Verdict.AC;
        Integer time = null;
        Integer memory = null;
        int passed = 0;
        for (var test : expected) {
            var fact = actual.get(Long.toString(test.id()));
            if (fact == null) throw new IllegalArgumentException("Missing runner case");
            var verdict = verdict(test, fact);
            if (verdict == Verdict.AC) passed++;
            else if (overall == Verdict.AC) overall = verdict;
            if (fact.runTimeMs() != null) {
                if (fact.runTimeMs() < 0 || fact.runTimeMs() > 60000) {
                    throw new IllegalArgumentException("Invalid runner duration");
                }
                time = (time == null ? 0 : time) + fact.runTimeMs();
            }
            if (fact.peakMemoryKiB() != null) {
                if (fact.peakMemoryKiB() < 0) throw new IllegalArgumentException("Invalid runner memory");
                memory = Math.max(memory == null ? 0 : memory, fact.peakMemoryKiB());
            }
            boolean expose = test.visibility() == PUBLIC && kind == Kind.SAMPLE;
            cases.add(new JudgedCase(test.id(), verdict, fact.runTimeMs(), fact.peakMemoryKiB(),
                    expose ? safeDiagnostic(fact.stdout()) : null, expose ? safeDiagnostic(fact.stderr()) : null));
        }
        return new Judgement(overall, score(kind, passed, expected.size()), time, memory, null, List.copyOf(cases));
    }

    private static Verdict verdict(TestCase test, RunnerPort.CaseFact fact) {
        if (fact.outcome() != RunnerPort.Outcome.OK) return Verdict.valueOf(fact.outcome().name());
        if (fact.stdout() == null || fact.stdout().getBytes(StandardCharsets.UTF_8).length > 65536) {
            throw new IllegalArgumentException("Runner did not supply bounded stdout");
        }
        return normalize(fact.stdout()).equals(normalize(test.expectedOutput())) ? Verdict.AC : Verdict.WA;
    }

    static String normalize(String output) {
        String normalized = output.replace("\r\n", "\n");
        return normalized.endsWith("\n") ? normalized.substring(0, normalized.length() - 1) : normalized;
    }

    private static BigDecimal score(Kind kind, int passed, int tests) {
        return kind == Kind.SAMPLE ? null : BigDecimal.valueOf(passed * 100L)
                .divide(BigDecimal.valueOf(tests), 2, RoundingMode.HALF_UP);
    }

    private static String safeDiagnostic(String text) {
        if (text == null) return null;
        // PostgreSQL text rejects U+0000. Keep output useful without retaining control sequences.
        String sanitized = text.replaceAll("[\\p{Cc}&&[^\\r\\n\\t]]", "\uFFFD");
        int size = 0;
        int index = 0;
        while (index < sanitized.length()) {
            int codePoint = sanitized.codePointAt(index);
            int cost = codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
            if (size + cost > 65536) break;
            size += cost;
            index += Character.charCount(codePoint);
        }
        return sanitized.substring(0, index);
    }
}
