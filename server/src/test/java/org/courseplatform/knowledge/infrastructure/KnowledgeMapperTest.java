package org.courseplatform.knowledge.infrastructure;

import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class KnowledgeMapperTest {
    @Test
    void parsesMapperAndBindsSameCourseValidationAndReachabilityParameters() {
        var configuration = new Configuration();
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.setArgNameBasedConstructorAutoMapping(true);
        configuration.addMapper(KnowledgeMapper.class);

        var count = configuration.getMappedStatement(KnowledgeMapper.class.getName() + ".countActiveNodes");
        var countSql = count.getBoundSql(Map.of("course", 7L, "ids", Set.of(11L, 12L)));
        assertEquals(3, countSql.getParameterMappings().size());
        assertTrue(countSql.getSql().contains("WHERE course_id=? AND status='ACTIVE'"));

        var reaches = configuration.getMappedStatement(KnowledgeMapper.class.getName() + ".reaches");
        var sql = reaches.getBoundSql(Map.of("course", 7L, "start", 13L, "end", 11L));
        assertEquals(3, sql.getParameterMappings().size());
        assertTrue(sql.getSql().contains("WITH RECURSIVE reachable"));
        assertTrue(sql.getSql().contains("edge.course_id=? AND edge.kind='PREREQUISITE'"));

        var update = configuration.getMappedStatement(KnowledgeMapper.class.getName() + ".updateNode");
        assertTrue(update.isFlushCacheRequired());
        assertTrue(update.isDirtySelect());
    }
}
