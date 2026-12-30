package org.courseplatform.course.api;

public interface CoursePort {
    CourseView visible(long id);
    CourseView requireTeacher(long id, boolean lock);
}
