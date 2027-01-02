package org.courseplatform.experiment.api;

import java.util.List;

/** Implemented by a composition adapter backed by the knowledge module's public course-scoped catalog. */
public interface ExperimentKnowledgePort {
    record Point(String id, String name) {}

    List<Point> selectable(long courseId);

    /** Validates current active references under the caller's course write transaction. */
    void requireActiveNodes(long courseId, List<Long> nodeIds);
}
