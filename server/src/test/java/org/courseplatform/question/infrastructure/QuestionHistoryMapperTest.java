package org.courseplatform.question.infrastructure;

import java.util.Map;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.SqlCommandType;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class QuestionHistoryMapperTest {
    private final Configuration configuration = new Configuration();

    QuestionHistoryMapperTest() {
        configuration.addMapper(QuestionHistoryMapper.class);
    }

    @Test void listAndCountShareCourseQuestionAndVersionBoundaries() {
        String list = sql("list");
        String count = sql("count");
        String filter = "WHERE q.course_id = ? AND q.id = ? AND v.version_no < q.current_version AND v.version_no < ?";
        assertTrue(list.contains(filter));
        assertTrue(count.endsWith(filter));
        assertTrue(list.startsWith("SELECT v.version_no AS version, v.difficulty, v.created_at FROM "));
        assertTrue(list.endsWith("ORDER BY v.version_no DESC LIMIT ? OFFSET ?"));
    }

    @Test void detailReadsTheExactHistoricalVersionInTheAuthorizedCourse() {
        String detail = sql("detail");
        assertTrue(detail.contains("JOIN question_version v ON v.question_id = q.id"));
        assertTrue(detail.endsWith("WHERE q.course_id = ? AND q.id = ? AND v.version_no < q.current_version AND v.version_no = ?"));
    }

    private String sql(String method) {
        var statement = configuration.getMappedStatement(QuestionHistoryMapper.class.getName() + "." + method);
        assertEquals(SqlCommandType.SELECT, statement.getSqlCommandType());
        BoundSql bound = statement.getBoundSql(Map.of("courseId", 42L, "id", 7L,
                "version", 1, "beforeVersion", 3, "limit", 2, "offset", 0));
        return bound.getSql().strip().replaceAll("\\s+", " ");
    }
}
