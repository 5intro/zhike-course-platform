package org.courseplatform.assignment.infrastructure;

import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.*;
import org.courseplatform.assignment.application.AssignmentModels.Version;

@Mapper
public interface AssignmentMapper {
    record Assignment(long id, Integer draftVersion, Integer publishedVersion) {}
    record ListItem(long id, String title, OffsetDateTime opensAt, OffsetDateTime dueAt, Integer publishedVersion) {}

    String VERSION_FIELDS = "version_no, title, requirements, opens_at, due_at, reason, created_at, published_at";
    String VISIBLE =
        """
        FROM assignment a JOIN assignment_version v ON v.assignment_id = a.id
          AND v.version_no = CASE WHEN CAST(#{studentId,jdbcType=BIGINT} AS bigint) IS NULL THEN a.draft_version ELSE a.published_version END
        WHERE a.course_id = #{courseId}
          AND (CAST(#{studentId,jdbcType=BIGINT} AS bigint) IS NULL OR (v.opens_at <= #{now}
            AND EXISTS (SELECT 1 FROM assignment_recipient r WHERE r.assignment_id = a.id AND r.student_id = #{studentId,jdbcType=BIGINT})))
        """;

    @Select("SELECT a.id, v.title, v.opens_at, v.due_at, a.published_version " + VISIBLE + " ORDER BY a.id DESC LIMIT #{limit} OFFSET #{offset}")
    List<ListItem> list(@Param("courseId") long courseId,
        @Param("studentId") Long studentId,
        @Param("now") OffsetDateTime now,
        @Param("limit") int limit,
        @Param("offset") int offset);

    @Select("SELECT count(*) " + VISIBLE)
    long count(@Param("courseId") long courseId, @Param("studentId") Long studentId, @Param("now") OffsetDateTime now);

    @Select("SELECT id, draft_version, published_version FROM assignment WHERE course_id = #{courseId} AND id = #{id}")
    Assignment find(@Param("courseId") long courseId, @Param("id") long id);

    @Select(value = "INSERT INTO assignment(course_id) VALUES (#{courseId}) RETURNING id", affectData = true)
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    long create(@Param("courseId") long courseId);

    @Insert("""
        INSERT INTO assignment_version(assignment_id, version_no, title, requirements, opens_at, due_at, reason, created_at)
        VALUES (#{id}, #{v.versionNo}, #{v.title}, #{v.requirements}, #{v.opensAt}, #{v.dueAt}, #{v.reason}, #{v.createdAt})
        """)
    void insertVersion(@Param("id") long id, @Param("v") Version v);

    @Update("UPDATE assignment SET draft_version = #{version} WHERE id = #{id}")
    void setDraft(@Param("id") long id, @Param("version") int version);

    @Update("UPDATE assignment SET published_version = #{version} WHERE id = #{id}")
    void setPublished(@Param("id") long id, @Param("version") int version);

    @Update("UPDATE assignment_version SET published_at = #{now} WHERE assignment_id = #{id} AND version_no = #{version}")
    void markPublished(@Param("id") long id, @Param("version") int version, @Param("now") OffsetDateTime now);

    @Select("SELECT " + VERSION_FIELDS + " FROM assignment_version WHERE assignment_id = #{id} AND version_no = #{version}")
    Version version(@Param("id") long id, @Param("version") int version);

    @Select("""
        SELECT
        """ + VERSION_FIELDS + " " + """
        FROM assignment_version WHERE assignment_id = #{id}
        ORDER BY version_no DESC LIMIT #{limit} OFFSET #{offset}
        """)
    List<Version> versions(@Param("id") long id, @Param("limit") int limit, @Param("offset") int offset);

    @Insert("INSERT INTO assignment_version_class(assignment_id, version_no, class_id) VALUES (#{id}, #{version}, #{classId})")
    void addClass(@Param("id") long id, @Param("version") int version, @Param("classId") long classId);

    @Insert("INSERT INTO assignment_knowledge(assignment_id, version_no, knowledge_id) VALUES (#{id}, #{version}, #{knowledgeId})")
    void addKnowledge(@Param("id") long id, @Param("version") int version, @Param("knowledgeId") long knowledgeId);

    @Select("SELECT class_id FROM assignment_version_class WHERE assignment_id = #{id} AND version_no = #{version} ORDER BY class_id")
    List<Long> classes(@Param("id") long id, @Param("version") int version);

    @Select("SELECT knowledge_id FROM assignment_knowledge WHERE assignment_id = #{id} AND version_no = #{version} ORDER BY knowledge_id")
    List<Long> knowledge(@Param("id") long id, @Param("version") int version);

    @Insert("INSERT INTO assignment_recipient(assignment_id, student_id) VALUES (#{id}, #{studentId})")
    void addRecipient(@Param("id") long id, @Param("studentId") long studentId);

    @Select("SELECT count(*) FROM assignment_recipient WHERE assignment_id = #{id}")
    long countRecipients(@Param("id") long id);

    @Select("SELECT count(DISTINCT student_id) FROM assignment_submission WHERE assignment_id = #{id}")
    long countSubmitted(@Param("id") long id);

    @Select("""
        SELECT EXISTS (
          SELECT 1 FROM assignment a JOIN assignment_version v
            ON v.assignment_id = a.id AND v.version_no = a.published_version
          WHERE a.course_id = #{courseId} AND v.due_at > #{now}
        )
        """)
    boolean blocksArchive(@Param("courseId") long courseId, @Param("now") OffsetDateTime now);

    @Select("""
        SELECT id FROM assignment WHERE course_id = #{courseId} AND published_version IS NOT NULL
        ORDER BY id FOR NO KEY UPDATE
        """)
    List<Long> lockPublishedForArchive(@Param("courseId") long courseId);
}
