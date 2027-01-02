package org.courseplatform.experiment.application;

import java.util.List;

public interface RunnerPort {
    enum JobStatus { QUEUED, COMPILING, RUNNING, COMPLETED, INFRA_FAILED, CANCELLED }
    enum CompileVerdict { CE, OLE }
    enum Outcome { OK, RE, TLE, MLE, OLE }
    enum Issue { UNAVAILABLE, REJECTED, MISSING_JOB }
    record CaseInput(String caseId, String stdin) {}
    record Request(String jobId, int attemptGeneration, String language, String templateVersion, String sourceCode,
                   String limitProfile, int timeLimitMs, int memoryLimitMiB, List<CaseInput> caseInputs) {}
    record CaseFact(String caseId, Outcome outcome, String stdout, String stderr,
                    Integer runTimeMs, Integer peakMemoryKiB) {}
    record Result(JobStatus status, CompileVerdict compileVerdict, String compileMessage, List<CaseFact> cases) {}

    boolean configured();
    boolean ready();
    String start(Request request) throws TransportFailure;
    Result status(String token) throws TransportFailure;

    /** A transport failure is ambiguous about whether execution has started or already ended. */
    class TransportFailure extends Exception {
        private final Issue issue;

        public TransportFailure() {
            this(Issue.UNAVAILABLE);
        }

        public TransportFailure(Issue issue) {
            super("Runner transport could not confirm the request outcome");
            this.issue = issue;
        }

        public Issue issue() { return issue; }
    }
}
