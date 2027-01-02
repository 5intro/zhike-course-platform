package org.courseplatform.course.api;

/** A course-owned callback invoked under the course lock before deleting a draft. */
public interface CourseDeletionGuard {
    boolean hasRecords(long courseId);
}
