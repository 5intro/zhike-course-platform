package org.courseplatform.assignment.api;

import java.util.List;

/** HOST-B adapter. Reject unknown, inactive or foreign-course knowledge IDs. */
public interface AssignmentKnowledge {
    void validate(long courseId, List<Long> knowledgeIds);
}
