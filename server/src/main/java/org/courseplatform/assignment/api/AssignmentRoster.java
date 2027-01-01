package org.courseplatform.assignment.api;

import java.util.List;

/** HOST-A adapter. Validate every class against the course and return its active, eligible students. */
public interface AssignmentRoster {
    List<Long> eligibleStudents(long courseId, List<Long> classIds);
}
