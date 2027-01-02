package org.courseplatform.exam.api;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import org.courseplatform.platform.web.PageResult;

/**
 * Read-only boundary for the question bank. The provider validates course authorization and
 * returns only selectable immutable source versions. An unavailable provider blocks publishing.
 * Snapshot lookup occurs while the calling transaction holds the course row lock.
 */
public interface ExamQuestionSource {
    record Option(String id, String text) {}
    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Answer(List<String> selectedOptionIds, Boolean booleanValue, String text) {}
    enum Type { SINGLE_CHOICE, MULTIPLE_CHOICE, TRUE_FALSE, SHORT_ANSWER }
    record Candidate(String id, Type type, String stem) {}
    record Snapshot(long questionId, long versionId, Type type, String stem, List<Option> options,
                    Answer answerKey, String explanation) {}

    PageResult<Candidate> search(long courseId, String query, int page, int pageSize);
    List<Snapshot> findCurrentVersions(long courseId, List<Long> questionIds);
}
