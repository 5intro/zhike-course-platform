package org.courseplatform.question.application;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.courseplatform.question.api.QuestionBankPort;
import org.courseplatform.question.domain.QuestionInput;
import org.courseplatform.question.domain.QuestionState.Status;
import org.courseplatform.question.infrastructure.QuestionMapper;
import org.courseplatform.question.infrastructure.QuestionMapper.Filter;
import org.courseplatform.question.infrastructure.QuestionMapper.VersionRow;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Service
public class QuestionSelection implements QuestionBankPort {
    private static final TypeReference<Map<String, Object>> CONTENT_MAP = new TypeReference<>() {};

    private final CoursePort courses;
    private final QuestionMapper questions;
    private final ObjectMapper json;

    QuestionSelection(CoursePort courses, QuestionMapper questions, ObjectMapper json) {
        this.courses = courses;
        this.questions = questions;
        this.json = json;
    }

    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResult<Candidate> search(long courseId, String query, int page, int pageSize) {
        requireTeacher(courseId);
        int offset = PageResult.offset(page, pageSize);
        var filter = new Filter(courseId, null, null, Status.AVAILABLE, searchText(query));
        var items = questions.list(filter, pageSize, offset).stream()
                .map(row -> new Candidate(row.id(), type(QuestionInput.Type.valueOf(row.typeCode())), row.stem()))
                .toList();
        return new PageResult<>(items, questions.count(filter), page, pageSize);
    }

    @Override
    @Transactional(readOnly = true)
    public List<Snapshot> findCurrentVersions(long courseId, List<Long> questionIds) {
        requireTeacher(courseId);
        if (questionIds == null || questionIds.size() > 50) {
            throw ApiException.invalid("请提供最多 50 个题目编号");
        }
        var ids = new HashSet<Long>();
        for (Long id : questionIds) {
            if (id == null || id <= 0 || !ids.add(id)) {
                throw ApiException.invalid("题目编号必须为互不重复的正整数");
            }
        }
        if (ids.isEmpty()) return List.of();
        return questions.currentAvailableVersions(courseId, List.copyOf(ids)).stream().map(this::snapshot).toList();
    }

    private void requireTeacher(long courseId) {
        if (courseId <= 0) throw ApiException.invalid("课程编号无效");
        courses.requireTeacher(courseId, false);
    }

    private static String searchText(String query) {
        try {
            return QuestionInput.text(query, "q", 120, true);
        } catch (QuestionInput.Invalid invalid) {
            throw ApiException.invalid(invalid.getMessage());
        }
    }

    private Snapshot snapshot(VersionRow row) {
        Type type = type(row.typeCode());
        try {
            var fields = json.readValue(row.content(), CONTENT_MAP);
            var content = QuestionInput.parseContent(row.typeCode(), fields);
            var options = content.options() == null ? List.<Option>of() : content.options().stream()
                    .map(option -> new Option(option.id(), option.text())).toList();
            var answer = switch (type) {
                case SINGLE_CHOICE, MULTIPLE_CHOICE -> new Answer(choiceIds(fields, content), null, null);
                case TRUE_FALSE -> new Answer(null, (Boolean) content.answer(), null);
                case SHORT_ANSWER -> new Answer(null, null, (String) content.answer());
            };
            var expectedFields = options.isEmpty() ? Set.of("answer") : Set.of("answer", "options");
            if (!fields.keySet().equals(expectedFields)) throw invalidSnapshot();
            return new Snapshot(row.questionId(), row.versionId(), type, row.stem(), options, answer, row.explanation());
        } catch (JacksonException | QuestionInput.Invalid invalid) {
            throw invalidSnapshot();
        }
    }

    private static List<String> choiceIds(Map<String, Object> fields, QuestionInput.Content content) {
        var storedOptions = content.options().stream()
                .map(option -> Map.of("id", option.id(), "text", option.text())).toList();
        if (!storedOptions.equals(fields.get("options")) || !content.answer().equals(fields.get("answer"))) {
            throw invalidSnapshot();
        }
        return ((List<?>) content.answer()).stream().map(String.class::cast).toList();
    }

    private static ApiException invalidSnapshot() {
        return ApiException.conflict("题库中存在无效版本，请检查后重试");
    }

    private static Type type(QuestionInput.Type type) {
        return type == QuestionInput.Type.MULTI_CHOICE ? Type.MULTIPLE_CHOICE : Type.valueOf(type.name());
    }
}
