package org.courseplatform.question.application;

import org.courseplatform.course.api.CoursePort;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.courseplatform.question.domain.QuestionHistory.Detail;
import org.courseplatform.question.domain.QuestionHistory.Page;
import org.courseplatform.question.domain.QuestionInput.Content;
import org.courseplatform.question.infrastructure.QuestionHistoryMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

@Service
public class QuestionHistoryService {
    private final CoursePort courses;
    private final QuestionHistoryMapper history;
    private final ObjectMapper json;

    public QuestionHistoryService(CoursePort courses, QuestionHistoryMapper history, ObjectMapper json) {
        this.courses = courses;
        this.history = history;
        this.json = json;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Page list(long courseId, long id, int page, int pageSize, Integer beforeVersion) {
        courses.requireTeacher(courseId, false);
        int offset = PageResult.offset(page, pageSize);
        if (beforeVersion != null && beforeVersion < 1) throw ApiException.invalid("版本边界不合法");

        Integer current = history.currentVersion(courseId, id);
        if (current == null) throw ApiException.missing();
        int boundary = beforeVersion == null ? current : Math.min(beforeVersion, current);
        return new Page(history.list(courseId, id, boundary, pageSize, offset),
                history.count(courseId, id, boundary), page, pageSize, boundary);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Detail detail(long courseId, long id, int version) {
        courses.requireTeacher(courseId, false);
        if (version < 1) throw ApiException.invalid("版本号不合法");
        var row = history.detail(courseId, id, version);
        if (row == null) throw ApiException.missing();
        return new Detail(row.id(), row.typeCode().name(), row.difficulty(), row.stem(), row.version(),
                row.createdAt(), row.explanation(), json.readValue(row.content(), Content.class));
    }
}
