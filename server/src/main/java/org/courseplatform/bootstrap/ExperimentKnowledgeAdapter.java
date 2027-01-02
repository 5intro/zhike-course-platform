package org.courseplatform.bootstrap;

import org.courseplatform.experiment.api.ExperimentKnowledgePort;
import org.courseplatform.knowledge.api.KnowledgePort;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
class ExperimentKnowledgeAdapter implements ExperimentKnowledgePort {
    private final KnowledgePort knowledge;

    ExperimentKnowledgeAdapter(KnowledgePort knowledge) {
        this.knowledge = knowledge;
    }

    @Override
    public List<Point> selectable(long courseId) {
        return knowledge.activePoints(courseId).stream().map(point -> new Point(point.id(), point.name())).toList();
    }

    @Override
    public void requireActiveNodes(long courseId, List<Long> nodeIds) {
        knowledge.requireActiveNodes(courseId, nodeIds);
    }
}
