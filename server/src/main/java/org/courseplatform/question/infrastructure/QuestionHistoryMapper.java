package org.courseplatform.question.infrastructure;

import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.courseplatform.question.domain.QuestionHistory.Revision;
import org.courseplatform.question.domain.QuestionInput.Type;

@Mapper
public interface QuestionHistoryMapper {
    record DetailRow(String id, Type typeCode, String difficulty, String stem, int version,
                     OffsetDateTime createdAt, String explanation, String content) {}

    String QUESTION = " FROM question q WHERE q.course_id = #{courseId} AND q.id = #{id}";
    String REVISIONS = """
        FROM question q
        JOIN question_version v ON v.question_id = q.id
        WHERE q.course_id = #{courseId} AND q.id = #{id}
          AND v.version_no < q.current_version
        """;
    String PAGE_SCOPE = REVISIONS + " AND v.version_no < #{beforeVersion} ";

    @Select("SELECT q.current_version" + QUESTION)
    Integer currentVersion(@Param("courseId") long courseId, @Param("id") long id);

    @Select("SELECT v.version_no AS version, v.difficulty, v.created_at " + PAGE_SCOPE
            + "ORDER BY v.version_no DESC LIMIT #{limit} OFFSET #{offset}")
    List<Revision> list(@Param("courseId") long courseId, @Param("id") long id,
                        @Param("beforeVersion") int beforeVersion, @Param("limit") int limit, @Param("offset") int offset);

    @Select("SELECT count(*) " + PAGE_SCOPE)
    long count(@Param("courseId") long courseId, @Param("id") long id, @Param("beforeVersion") int beforeVersion);

    @Select("""
        SELECT q.id::text AS id, q.type_code, v.difficulty, v.stem, v.version_no AS version,
               v.created_at, v.explanation, v.content::text AS content
        """ + REVISIONS + " AND v.version_no = #{version}")
    DetailRow detail(@Param("courseId") long courseId, @Param("id") long id, @Param("version") int version);
}
