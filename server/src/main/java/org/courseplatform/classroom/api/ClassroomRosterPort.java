package org.courseplatform.classroom.api;

import java.util.List;

public interface ClassroomRosterPort {
    boolean linkedClasses(long courseId, List<Long> classIds);

    /** Caller holds the course row lock. Selected class rows are locked in ID order. */
    List<Long> activeStudents(long courseId, List<Long> classIds);
}
