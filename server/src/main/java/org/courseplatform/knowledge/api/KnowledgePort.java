package org.courseplatform.knowledge.api;

import java.util.Collection;
import java.util.List;

public interface KnowledgePort {
    record ActivePoint(String id, String name) {}

    /** Lists active references for one course after the caller has authorized teaching access. */
    List<ActivePoint> activePoints(long courseId);

    /**
     * Rejects missing, inactive or foreign nodes without disclosing their other course.
     * Call within the consumer's write transaction, after authorizing and locking the course
     * via CoursePort, before writing a new binding. Historical reads may include inactive nodes.
     */
    void requireActiveNodes(long courseId, Collection<Long> nodeIds);
}
