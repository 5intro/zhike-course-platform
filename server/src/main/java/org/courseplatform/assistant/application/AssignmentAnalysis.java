package org.courseplatform.assistant.application;

import org.courseplatform.assignment.api.AssignmentContextPort;
import org.courseplatform.assignment.api.AssignmentContextPort.Prompt;
import org.courseplatform.assistant.infrastructure.AnalysisMapper;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

@Service
public class AssignmentAnalysis {
    private final AssignmentContextPort assignments;
    private final AnalysisMapper analyses;
    private final AssignmentTutor tutor;

    public record View(int versionNo, String status, String answer) {}

    public AssignmentAnalysis(AssignmentContextPort assignments, AnalysisMapper analyses, ObjectProvider<AssignmentTutor> tutor) {
        this.assignments = assignments;
        this.analyses = analyses;
        this.tutor = tutor.getIfAvailable();
    }

    public View read(long courseId, long id, int version) {
        assignments.learnerPrompt(courseId, id, version);
        var answer = analyses.find(id, CurrentUser.get().id(), version);
        if (answer != null) return new View(version, "READY", answer);
        return new View(version, tutor == null ? "UNAVAILABLE" : "NOT_REQUESTED", null);
    }

    public View generate(long courseId, long id, int version) {
        var prompt = assignments.learnerPrompt(courseId, id, version);
        var student = CurrentUser.get().id();
        var existing = analyses.find(id, student, version);
        if (existing != null) return new View(version, "READY", existing);
        var answer = request(prompt);
        analyses.save(id, student, version, answer);
        return new View(version, "READY", analyses.find(id, student, version));
    }

    private String request(Prompt prompt) {
        if (tutor == null) throw unavailable();
        String answer;
        try {
            answer = tutor.explain(prompt);
        } catch (RuntimeException failure) {
            throw unavailable();
        }
        if (answer == null || answer.isBlank() || answer.length() > 8000 || answer.indexOf(0) >= 0) throw unavailable();
        return answer;
    }

    private static ApiException unavailable() {
        return new ApiException(503, "TUTOR_UNAVAILABLE", "辅导暂时不可用，作业仍可提交");
    }
}
