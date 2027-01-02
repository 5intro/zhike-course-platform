package org.courseplatform.bootstrap;

import java.util.List;
import org.courseplatform.exam.api.ExamQuestionSource;
import org.courseplatform.platform.web.PageResult;
import org.courseplatform.question.api.QuestionBankPort;
import org.springframework.stereotype.Component;

@Component
final class ExamQuestionBankAdapter implements ExamQuestionSource {
    private final QuestionBankPort bank;

    ExamQuestionBankAdapter(QuestionBankPort bank) {
        this.bank = bank;
    }

    @Override
    public PageResult<Candidate> search(long courseId, String query, int page, int pageSize) {
        var matches = bank.search(courseId, query, page, pageSize);
        var candidates = matches.items().stream()
            .map(row -> new Candidate(row.id(), type(row.type()), row.stem())).toList();
        return new PageResult<>(candidates, matches.total(), matches.page(), matches.pageSize());
    }

    @Override
    public List<Snapshot> findCurrentVersions(long courseId, List<Long> questionIds) {
        return bank.findCurrentVersions(courseId, questionIds).stream().map(this::snapshot).toList();
    }

    private Snapshot snapshot(QuestionBankPort.Snapshot source) {
        var options = source.options().stream().map(option -> new Option(option.id(), option.text())).toList();
        var answer = source.answerKey();
        return new Snapshot(source.questionId(), source.versionId(), type(source.type()), source.stem(), options,
            new Answer(answer.selectedOptionIds(), answer.booleanValue(), answer.text()), source.explanation());
    }

    private Type type(QuestionBankPort.Type source) {
        return switch (source) {
            case SINGLE_CHOICE -> Type.SINGLE_CHOICE;
            case MULTIPLE_CHOICE -> Type.MULTIPLE_CHOICE;
            case TRUE_FALSE -> Type.TRUE_FALSE;
            case SHORT_ANSWER -> Type.SHORT_ANSWER;
        };
    }
}
