package org.courseplatform.assistant.application;

import org.courseplatform.assignment.api.AssignmentContextPort.Prompt;

/** The provider receives only the learner-visible assignment title and requirements. */
public interface AssignmentTutor {
    /** Return a complete answer or throw on a failed or interrupted request. */
    String explain(Prompt prompt);
}
