package org.courseplatform.assignment.application;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;
import org.courseplatform.assignment.infrastructure.AssignmentMapper;
import org.courseplatform.course.api.CourseActivityPort;
import org.springframework.stereotype.Component;

@Component
public class AssignmentArchiveBlocker implements CourseActivityPort.Contributor {
    private final AssignmentMapper assignments;
    private final Clock clock;

    public AssignmentArchiveBlocker(AssignmentMapper assignments, Clock clock) {
        this.assignments = assignments;
        this.clock = clock;
    }

    @Override
    public List<String> blockers(long courseId) {
        if (assignments.blocksArchive(courseId, OffsetDateTime.now(clock))) return List.of("作业提交窗口尚未结束");
        // The course transaction holds the course row. Serialize archiving with short answer writes.
        assignments.lockPublishedForArchive(courseId);
        return List.of();
    }
}
