package org.courseplatform.question.api;

import java.util.List;
import org.courseplatform.platform.web.PageResult;

/**
 * Teacher-only selection and current-version reads for consumers such as exams.
 * Version IDs identify immutable question_version rows.
 */
public interface QuestionBankPort {
    enum Type { SINGLE_CHOICE, MULTIPLE_CHOICE, TRUE_FALSE, SHORT_ANSWER }

    record Candidate(String id, Type type, String stem) {}
    record Option(String id, String text) {}
    record Answer(List<String> selectedOptionIds, Boolean booleanValue, String text) {}
    record Snapshot(long questionId, long versionId, Type type, String stem, List<Option> options,
                    Answer answerKey, String explanation) {}

    PageResult<Candidate> search(long courseId, String query, int page, int pageSize);

    /**
     * Returns at most one current version per requested ID, in unspecified order.
     * IDs outside the course and questions unavailable for selection are omitted.
     */
    List<Snapshot> findCurrentVersions(long courseId, List<Long> questionIds);
}
