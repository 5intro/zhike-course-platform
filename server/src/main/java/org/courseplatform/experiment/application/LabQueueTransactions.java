package org.courseplatform.experiment.application;

import org.courseplatform.experiment.application.ExperimentModels.Status;
import org.courseplatform.experiment.infrastructure.LabQueueMapper;
import org.courseplatform.experiment.infrastructure.LabQueueMapper.Job;
import org.courseplatform.experiment.infrastructure.LabSubmissionMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.UUID;

@Service
class LabQueueTransactions {
    record Lease(Job job, String id) {}

    private final LabQueueMapper queue;
    private final LabSubmissionMapper submissions;
    private final Clock clock;

    LabQueueTransactions(LabQueueMapper queue, LabSubmissionMapper submissions, Clock clock) {
        this.queue = queue;
        this.submissions = submissions;
        this.clock = clock;
    }

    @Transactional
    public Lease claim(boolean admitNew) {
        submissions.lockGate();
        var now = OffsetDateTime.now(clock);
        var job = queue.active();
        if (job == null) {
            if (!admitNew) return null;
            job = queue.queued(now);
        }
        if (job == null || job.nextPollAt().isAfter(now)
                || (job.leaseUntil() != null && job.leaseUntil().isAfter(now))) return null;
        String id = UUID.randomUUID().toString();
        queue.lease(job.id(), id, now.plusSeconds(20));
        queue.beginAttempt(job.id(), job.attemptGeneration(), now);
        return new Lease(job, id);
    }

    @Transactional
    public void defer(Lease lease, String token, Status state, int delayMillis, RunnerPort.Issue issue) {
        var job = own(lease);
        if (job == null) return;
        queue.schedule(job.id(), state, token, OffsetDateTime.now(clock).plusNanos(delayMillis * 1_000_000L), issue);
    }

    @Transactional
    public void completed(Lease lease, LabJudge.Judgement result) {
        var job = own(lease);
        if (job == null) return;
        var now = OffsetDateTime.now(clock);
        for (var test : result.cases()) {
            queue.result(job.id(), job.experimentVersionId(), test.caseId(), test.verdict(), test.runTimeMs(),
                    test.peakMemoryKiB(), test.stdout(), test.stderr());
        }
        queue.finishAttempt(job.id(), job.attemptGeneration(), Status.COMPLETED, now);
        queue.finish(job.id(), Status.COMPLETED, result.verdict(), result.score(), result.runTimeMs(),
                result.peakMemoryKiB(), result.compileMessage(), now);
    }

    @Transactional
    public void failed(Lease lease, boolean retryable) {
        var job = own(lease);
        if (job == null) return;
        var now = OffsetDateTime.now(clock);
        var status = retryable ? Status.INFRA_FAILED : Status.CANCELLED;
        queue.finishAttempt(job.id(), job.attemptGeneration(), status, now);
        if (retryable && job.attemptGeneration() < 3) {
            queue.retry(job.id(), now.plusSeconds(job.attemptGeneration() * 5L));
            return;
        }
        queue.finish(job.id(), status, null, null, null, null, null, now);
    }

    private Job own(Lease lease) {
        var job = queue.lock(lease.job().id());
        if (job == null || job.attemptGeneration() != lease.job().attemptGeneration()
                || !lease.id().equals(job.leaseId()) || !OffsetDateTime.now(clock).isBefore(job.leaseUntil())) {
            return null;
        }
        return job;
    }
}
