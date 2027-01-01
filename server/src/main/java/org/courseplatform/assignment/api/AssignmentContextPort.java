package org.courseplatform.assignment.api;

public interface AssignmentContextPort {
    Prompt learnerPrompt(long courseId, long assignmentId, int versionNo);

    /** Only the public assignment text belongs in this projection. */
    record Prompt(int versionNo, String title, String requirements) {}
}
