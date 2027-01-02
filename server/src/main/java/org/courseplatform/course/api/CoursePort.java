package org.courseplatform.course.api;

public interface CoursePort {
    CourseView visible(long id);

    /** Rechecks visibility after taking the course lock in the caller's write transaction. */
    CourseView visibleForUpdate(long id);

    /** A locking call must run inside the caller's write transaction. */
    CourseView requireTeacher(long id, boolean lock);

    /** Authorizes teaching and rejects archived courses while holding the course write lock. */
    CourseView requireWritableTeacher(long id);

    /**
     * Locks the course in the caller's existing write transaction, rechecks teaching access,
     * and requires the course to be open. Call before publishing or reopening an activity.
     */
    CourseView requireOpenForPublication(long courseId);
}
