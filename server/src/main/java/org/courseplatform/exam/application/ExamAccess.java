package org.courseplatform.exam.application;

import org.courseplatform.course.api.CoursePort;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.exam.infrastructure.ExamMapper;
import org.courseplatform.exam.infrastructure.ExamMapper.ExamRow;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Component;

@Component
class ExamAccess {
    private final CoursePort courses;
    private final ExamMapper exams;

    ExamAccess(CoursePort courses, ExamMapper exams) {
        this.courses = courses;
        this.exams = exams;
    }

    ExamRow get(long id) {
        var exam = exams.get(id);
        if (exam == null) throw ApiException.missing();
        return exam;
    }

    ExamRow teacher(long id) {
        var exam = get(id);
        teacherCourse(exam.courseId());
        return exam;
    }

    void teacherCourse(long courseId) {
        courses.requireTeacher(courseId, false);
    }

    CourseView writableCourse(long courseId) {
        var course = courses.requireTeacher(courseId, true);
        // HOST-B may revoke authorization while this request is waiting for the course lock.
        teacherCourse(courseId);
        if ("ARCHIVED".equals(course.status())) throw ApiException.conflict("归档课程只读");
        return course;
    }

    ExamRow student(long id, long actor) {
        CurrentUser.get().require("STUDENT");
        var exam = get(id);
        student(exam, actor);
        return exam;
    }

    void student(ExamRow exam, long actor) {
        if (exam.publishedAt() == null || !exams.isRecipient(exam.id(), actor)) throw ApiException.missing();
        courses.visible(exam.courseId());
    }
}
