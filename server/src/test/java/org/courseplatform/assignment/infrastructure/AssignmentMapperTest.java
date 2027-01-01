package org.courseplatform.assignment.infrastructure;

import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.Map;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AssignmentMapperTest {
    @Test void myBatisCanBindRoleScopedListsAndCountDistinctSubmitters() {
        var mybatis = new Configuration();
        mybatis.addMapper(AssignmentMapper.class);
        mybatis.addMapper(SubmissionMapper.class);
        var statement = mybatis.getMappedStatement(AssignmentMapper.class.getName() + ".list");
        Map<String, Object> parameters = new HashMap<>();
        parameters.put("courseId", 2L);
        parameters.put("studentId", null);
        parameters.put("now", OffsetDateTime.parse("2027-01-01T08:00:00Z"));
        parameters.put("offset", 0);
        parameters.put("limit", 20);
        var sql = statement.getBoundSql(parameters);
        assertEquals(3L, sql.getParameterMappings().stream()
            .filter(mapping -> mapping.getProperty().equals("studentId")).count());
        assertTrue(sql.getSql().contains("a.course_id = ?"));
        assertTrue(sql.getSql().contains("r.student_id = ?"));

        var count = mybatis.getMappedStatement(AssignmentMapper.class.getName() + ".countSubmitted").getBoundSql(Map.of("id", 11L));
        assertTrue(count.getSql().contains("count(DISTINCT student_id)"));
        assertEquals("id", count.getParameterMappings().getFirst().getProperty());
    }
}
