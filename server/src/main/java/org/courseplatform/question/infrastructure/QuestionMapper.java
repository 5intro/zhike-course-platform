package org.courseplatform.question.infrastructure;

import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.courseplatform.question.domain.QuestionInput;
import org.courseplatform.question.domain.QuestionInput.Difficulty;
import org.courseplatform.question.domain.QuestionInput.Type;
import org.courseplatform.question.domain.QuestionView.Summary;
import org.courseplatform.question.domain.QuestionView.TypeName;

@Mapper
public interface QuestionMapper {
    record Snapshot(String id, String typeCode, String difficulty, String stem, int version, String explanation, String content) {}
    record Filter(long courseId, Type typeCode, Difficulty difficulty, String q) {}

    @Select("""
        SELECT t.type_code, coalesce(n.display_name, t.display_name) AS display_name
        FROM question_type t
        LEFT JOIN question_type_name n ON n.type_code = t.type_code AND n.course_id = #{courseId}
        ORDER BY t.sort_order
        """)
    List<TypeName> types(long courseId);

    @Insert("""
        INSERT INTO question_type_name(course_id, type_code, display_name)
        VALUES (#{courseId}, #{typeCode}, #{displayName})
        ON CONFLICT (course_id, type_code) DO UPDATE SET display_name = EXCLUDED.display_name
        """)
    void rename(@Param("courseId") long courseId, @Param("typeCode") Type typeCode, @Param("displayName") String displayName);

    @Select(value = """
        INSERT INTO question(course_id, type_code, created_by)
        VALUES (#{input.courseId}, #{input.typeCode}, #{actor}) RETURNING id
        """, affectData = true)
    long create(@Param("input") QuestionInput input, @Param("actor") long actor);

    @Insert("""
        INSERT INTO question_version(question_id, version_no, difficulty, stem, explanation, content)
        VALUES (#{id}, 1, #{input.difficulty}, #{input.stem}, #{input.explanation}, CAST(#{content} AS jsonb))
        """)
    void insertFirst(@Param("id") long id, @Param("input") QuestionInput input, @Param("content") String content);

    String CURRENT = """
        FROM question q
        JOIN question_version v ON v.question_id = q.id AND v.version_no = q.current_version
        """;
    String FILTER = """
        WHERE q.course_id = #{filter.courseId}
        <if test="filter.typeCode != null"> AND q.type_code = #{filter.typeCode} </if>
        <if test="filter.difficulty != null"> AND v.difficulty = #{filter.difficulty} </if>
        <if test="filter.q != ''"> AND strpos(lower(v.stem), lower(#{filter.q})) > 0 </if>
        """;
    String SUMMARY = "SELECT q.id::text AS id, q.type_code, v.difficulty, v.stem, v.version_no AS version ";

    @Select("<script>" + SUMMARY + CURRENT + FILTER + " ORDER BY q.id DESC LIMIT #{limit} OFFSET #{offset}</script>")
    List<Summary> list(@Param("filter") Filter filter, @Param("limit") int limit, @Param("offset") int offset);

    @Select("<script>SELECT count(*) " + CURRENT + FILTER + "</script>")
    long count(@Param("filter") Filter filter);

    @Select(SUMMARY + ", v.explanation, v.content::text AS content " + CURRENT
            + "WHERE q.course_id = #{courseId} AND q.id = #{id}")
    Snapshot detail(@Param("courseId") long courseId, @Param("id") long id);
}
