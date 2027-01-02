package org.courseplatform.assignment.api;

public interface AssignmentContextPort {
    LearnerContext learnerContext(long courseId, long assignmentId, int versionNo);

    /** Call within the short transaction that persists an answer. */
    void lockAnalysisWrite(long courseId, long assignmentId, int versionNo);

    record LearnerContext(Prompt prompt, boolean canGenerate) {}

    /** Only the public assignment text belongs in this projection. */
    record Prompt(int versionNo, String title, String requirements) {}
}
