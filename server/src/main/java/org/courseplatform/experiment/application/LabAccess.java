package org.courseplatform.experiment.application;

import org.courseplatform.course.api.CoursePort;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.experiment.infrastructure.ExperimentMapper;
import org.courseplatform.experiment.infrastructure.ExperimentMapper.Experiment;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Component;

@Component
class LabAccess {
    private final ExperimentMapper experiments;
    private final CoursePort courses;

    LabAccess(ExperimentMapper experiments, CoursePort courses) {
        this.experiments = experiments;
        this.courses = courses;
    }

    Experiment experiment(long id) {
        var row = experiments.experiment(id);
        if (row == null) throw ApiException.missing();
        return row;
    }

    CourseView course(long id) {
        return courses.visible(id);
    }

    CourseView lockVisibleCourse(long id) {
        return courses.visibleForUpdate(id);
    }

    CourseView teacherCourse(long id, boolean lock) {
        var course = courses.requireTeacher(id, lock);
        // A grant may change while the transaction waits for the course row.
        return lock ? courses.requireTeacher(id, false) : course;
    }

    /** Global lock order is course, experiment, then queue gate or submission row. */
    Experiment teacherExperiment(long id, boolean lock) {
        var row = experiment(id);
        teacherCourse(row.courseId(), lock);
        return lock ? experiments.lock(id) : row;
    }

    Experiment studentExperiment(long id) {
        CurrentUser.get().require("STUDENT");
        var row = experiment(id);
        course(row.courseId());
        return row;
    }

    static long id(String value) {
        try {
            long id = Long.parseLong(value);
            if (id > 0) return id;
        } catch (NumberFormatException ignored) {
            // Parameter decoding uses the same client-facing error as field validation.
        }
        throw ApiException.invalid("记录编号格式不正确");
    }

    static void writable(CourseView course) {
        if ("ARCHIVED".equals(course.status())) throw ApiException.conflict("归档课程只读");
    }

    static void open(CourseView course) {
        if (!"OPEN".equals(course.status())) throw ApiException.conflict("只能在开放课程中发布或提交实验");
    }
}
