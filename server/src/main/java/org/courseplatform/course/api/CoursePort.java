package org.courseplatform.course.api;

public interface CoursePort {
    CourseView visible(long id);

    /** A locking call must run inside the caller's write transaction. */
    CourseView requireTeacher(long id, boolean lock);

    /** Authorizes teaching and rejects archived courses while holding the course write lock. */
    CourseView requireWritableTeacher(long id);
}
