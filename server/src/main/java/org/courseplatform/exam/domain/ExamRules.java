package org.courseplatform.exam.domain;

import static org.courseplatform.exam.api.ExamQuestionSource.Type.*;
import static org.courseplatform.exam.domain.ExamModels.GradingRule.*;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.courseplatform.exam.api.ExamQuestionSource.Answer;
import org.courseplatform.exam.api.ExamQuestionSource.Option;
import org.courseplatform.exam.domain.ExamModels.QuestionPick;
import org.courseplatform.exam.domain.ExamModels.Snapshot;
import org.courseplatform.platform.web.ApiException;

public final class ExamRules {
    private static final BigDecimal FULL_MARKS = new BigDecimal("100");
    private static final Instant MAX_DATE = Instant.parse("9999-01-01T00:00:00Z");

    private ExamRules() {}

    public static long id(String raw) {
        try {
            long id = Long.parseLong(raw);
            if (id > 0 && Long.toString(id).equals(raw)) return id;
        } catch (NumberFormatException ignored) {
            // Treat an out-of-range bigint as invalid input.
        }
        throw ApiException.invalid("对象编号无效");
    }

    public static void validateWindow(Instant opens, Instant ends, int minutes) {
        if (opens.isBefore(Instant.EPOCH) || ends.isAfter(MAX_DATE)
            || opens.getNano() % 1000 != 0 || ends.getNano() % 1000 != 0
            || minutes < 1 || minutes > 1440 || ends.isBefore(opens.plus(minutes, ChronoUnit.MINUTES))) {
            throw ApiException.invalid("考试时长须为 1 至 1440 分钟且不得超过考试时间窗，时间精度应为微秒或更粗");
        }
    }

    public static Instant deadline(Instant started, Instant ends, int minutes) {
        var personal = started.plus(minutes, ChronoUnit.MINUTES);
        return personal.isBefore(ends) ? personal : ends;
    }

    public static void validateTotal(List<QuestionPick> questions) {
        var total = questions.stream().map(QuestionPick::points).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (total.compareTo(FULL_MARKS) != 0) throw ApiException.invalid("发布时至少包含一道试题且试卷总分必须为 100 分");
    }

    public static void validateAnswer(Snapshot question, Answer answer) {
        if (answer == null) return;
        var selected = answer.selectedOptionIds();
        boolean valid = switch (question.type()) {
            case SINGLE_CHOICE, MULTIPLE_CHOICE -> selected != null && !selected.isEmpty()
                && selected.size() <= question.options().size()
                && (question.type() != SINGLE_CHOICE || selected.size() == 1)
                && answer.text() == null && answer.booleanValue() == null && validOptions(question.options(), selected);
            case TRUE_FALSE -> selected == null && answer.text() == null && answer.booleanValue() != null;
            case SHORT_ANSWER -> selected == null && answer.booleanValue() == null && validText(answer.text(), 4000);
        };
        if (!valid) throw ApiException.invalid("答案格式与当前题型不符");
    }

    private static boolean validOptions(List<Option> options, List<String> selected) {
        Set<String> ids = new HashSet<>();
        options.forEach(option -> ids.add(option.id()));
        return new HashSet<>(selected).size() == selected.size() && ids.containsAll(selected);
    }

    public static boolean validText(String value, int max) {
        return value != null && value.length() <= max && value.indexOf(0) < 0
            && StandardCharsets.UTF_8.newEncoder().canEncode(value);
    }

    public static BigDecimal automaticScore(Snapshot question, Answer answer, BigDecimal points) {
        if (question.gradingRule() == MANUAL_V1) return null;
        if (answer == null) return BigDecimal.ZERO;
        boolean correct = switch (question.type()) {
            case SINGLE_CHOICE, MULTIPLE_CHOICE -> new HashSet<>(answer.selectedOptionIds())
                .equals(new HashSet<>(question.answerKey().selectedOptionIds()));
            case TRUE_FALSE -> answer.booleanValue().equals(question.answerKey().booleanValue());
            case SHORT_ANSWER -> throw new IllegalStateException("Short answer requires manual grading");
        };
        return correct ? points : BigDecimal.ZERO;
    }
}
