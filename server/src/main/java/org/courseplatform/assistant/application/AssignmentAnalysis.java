package org.courseplatform.assistant.application;

import org.courseplatform.assignment.api.AssignmentContextPort;
import org.courseplatform.assistant.infrastructure.AnalysisMapper;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Service;

@Service
public class AssignmentAnalysis {
    private final AssignmentContextPort assignments;
    private final AnalysisMapper analyses;
    private final AnalysisAnswers answers;
    private final TutorCalls tutor;

    public record View(int versionNo, String status, String answer) {}

    public AssignmentAnalysis(AssignmentContextPort assignments, AnalysisMapper analyses, AnalysisAnswers answers, TutorCalls tutor) {
        this.assignments = assignments;
        this.analyses = analyses;
        this.answers = answers;
        this.tutor = tutor;
    }

    public View read(long courseId, long id, int version) {
        var context = assignments.learnerContext(courseId, id, version);
        var answer = analyses.find(id, CurrentUser.get().id(), version);
        if (answer != null) return new View(version, "READY", answer);
        if (!context.canGenerate()) return new View(version, "READ_ONLY", null);
        return new View(version, tutor.configured() ? "NOT_REQUESTED" : "UNAVAILABLE", null);
    }

    public View generate(long courseId, long id, int version) {
        var context = assignments.learnerContext(courseId, id, version);
        var student = CurrentUser.get().id();
        var existing = analyses.find(id, student, version);
        if (existing != null) return new View(version, "READY", existing);
        if (!context.canGenerate()) throw ApiException.conflict("归档课程只读");
        var answer = tutor.explain(context.prompt());
        if (answer == null || answer.isBlank() || answer.length() > 8000 || answer.indexOf(0) >= 0) {
            throw TutorCalls.unavailable();
        }
        return new View(version, "READY", answers.save(courseId, id, student, version, answer));
    }
}
