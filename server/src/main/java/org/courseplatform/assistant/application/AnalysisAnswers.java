package org.courseplatform.assistant.application;

import org.courseplatform.assignment.api.AssignmentContextPort;
import org.courseplatform.assistant.infrastructure.AnalysisMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AnalysisAnswers {
    private final AssignmentContextPort assignments;
    private final AnalysisMapper analyses;

    public AnalysisAnswers(AssignmentContextPort assignments, AnalysisMapper analyses) {
        this.assignments = assignments;
        this.analyses = analyses;
    }

    @Transactional
    public String save(long courseId, long id, long student, int version, String answer) {
        assignments.lockAnalysisWrite(courseId, id, version);
        analyses.save(id, student, version, answer);
        return analyses.find(id, student, version);
    }
}
