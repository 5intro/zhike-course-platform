package org.courseplatform.knowledge.application;

import org.courseplatform.course.api.CourseDeletionGuard;
import org.courseplatform.knowledge.api.KnowledgePort;
import org.courseplatform.knowledge.infrastructure.KnowledgeMapper;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;

@Component
public class KnowledgeScope implements KnowledgePort, CourseDeletionGuard {
    private final KnowledgeMapper mapper;

    public KnowledgeScope(KnowledgeMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public List<ActivePoint> activePoints(long courseId) {
        return mapper.activePoints(courseId);
    }

    @Override
    public void requireActiveNodes(long courseId, Collection<Long> nodeIds) {
        if (nodeIds == null) throw ApiException.invalid("缺少知识点列表");
        var unique = new HashSet<>(nodeIds);
        if (unique.stream().anyMatch(id -> Objects.isNull(id) || id <= 0)
                || (!unique.isEmpty() && mapper.countActiveNodes(courseId, unique) != unique.size())) {
            throw ApiException.invalid("请选择本课程内有效的知识点");
        }
    }

    @Override
    public boolean hasRecords(long courseId) {
        return mapper.hasGraph(courseId);
    }
}
