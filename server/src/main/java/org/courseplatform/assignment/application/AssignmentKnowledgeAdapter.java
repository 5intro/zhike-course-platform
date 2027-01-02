package org.courseplatform.assignment.application;

import java.util.List;
import org.courseplatform.assignment.api.AssignmentKnowledge;
import org.courseplatform.knowledge.api.KnowledgePort;
import org.springframework.stereotype.Component;

@Component
public class AssignmentKnowledgeAdapter implements AssignmentKnowledge {
    private final KnowledgePort knowledge;

    public AssignmentKnowledgeAdapter(KnowledgePort knowledge) {
        this.knowledge = knowledge;
    }

    @Override
    public void validate(long courseId, List<Long> knowledgeIds) {
        knowledge.requireActiveNodes(courseId, knowledgeIds);
    }
}
