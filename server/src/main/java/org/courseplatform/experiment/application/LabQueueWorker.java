package org.courseplatform.experiment.application;

import org.courseplatform.experiment.application.ExperimentModels.Kind;
import org.courseplatform.experiment.application.ExperimentModels.Status;
import org.courseplatform.experiment.application.ExperimentModels.Visibility;
import org.courseplatform.experiment.infrastructure.ExperimentMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "app.lab.runner-enabled", havingValue = "true")
public class LabQueueWorker {
    private static final Logger LOG = LoggerFactory.getLogger(LabQueueWorker.class);

    private final RunnerPort runner;
    private final LabQueueTransactions queue;
    private final ExperimentMapper experiments;

    LabQueueWorker(RunnerPort runner, LabQueueTransactions queue, ExperimentMapper experiments) {
        this.runner = runner;
        this.queue = queue;
        this.experiments = experiments;
    }

    @Scheduled(fixedDelay = 1500)
    public void tick() {
        if (!runner.configured()) return;
        var lease = queue.claim(runner.ready());
        if (lease == null) return;
        var job = lease.job();
        var version = experiments.version(job.experimentVersionId());
        var selected = job.kind() == Kind.SAMPLE ? Visibility.PUBLIC : Visibility.HIDDEN;
        var tests = experiments.cases(version.id(), false, selected);

        try {
            if (job.runnerToken() == null) {
                // Retransmit the same generation if the runner accepted but its response did not arrive.
                var request = new RunnerPort.Request(Long.toString(job.id()), job.attemptGeneration(), "c", "c17-v1",
                        job.sourceCode(), "LAB_V1", version.timeLimitMs(), version.memoryLimitMiB(),
                        tests.stream().map(test -> new RunnerPort.CaseInput(Long.toString(test.id()), test.stdin())).toList());
                String token = runner.start(request);
                queue.defer(lease, token, Status.COMPILING, 1000, null);
                return;
            }
            var result = runner.status(job.runnerToken());
            if (result.status() == null) throw new RunnerPort.TransportFailure();
            switch (result.status()) {
                case QUEUED, COMPILING -> queue.defer(lease, job.runnerToken(), Status.COMPILING, 1000, null);
                case RUNNING -> queue.defer(lease, job.runnerToken(), Status.RUNNING, 1000, null);
                case COMPLETED -> {
                    try {
                        queue.completed(lease, LabJudge.grade(job.kind(), tests, result));
                    } catch (IllegalArgumentException e) {
                        // An authenticated terminal response confirms cleanup even when the facts are invalid.
                        LOG.warn("Invalid terminal lab response, submission {}, generation {}", job.id(), job.attemptGeneration());
                        queue.failed(lease, true);
                    }
                }
                case INFRA_FAILED -> queue.failed(lease, true);
                case CANCELLED -> queue.failed(lease, false);
            }
        } catch (RunnerPort.TransportFailure e) {
            if (job.runnerIssue() != e.issue()) {
                LOG.warn("Lab queue waiting for runner proof: {}, submission {}, generation {}",
                        e.issue(), job.id(), job.attemptGeneration());
            }
            var state = job.status() == Status.RUNNING ? Status.RUNNING : Status.COMPILING;
            int delay = e.issue() == RunnerPort.Issue.UNAVAILABLE ? 5000 : 30000;
            queue.defer(lease, job.runnerToken(), state, delay, e.issue());
        }
    }
}
