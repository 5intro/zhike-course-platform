package org.courseplatform.exam.application;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

@Configuration(proxyBeanMethods = false)
@EnableScheduling
class ExamDeadlineSweep {
    private static final Logger LOG = LoggerFactory.getLogger(ExamDeadlineSweep.class);
    private final ExamAttemptService attempts;

    ExamDeadlineSweep(ExamAttemptService attempts) {
        this.attempts = attempts;
    }

    @Scheduled(fixedDelayString = "${app.exam.sweep-delay-ms:5000}")
    void sweep() {
        for (long id : attempts.expiredIds()) {
            try {
                attempts.sealExpired(id);
            } catch (RuntimeException error) {
                LOG.warn("Failed to seal due exam attempt {}", id, error);
            }
        }
    }
}
