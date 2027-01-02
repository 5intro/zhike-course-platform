package org.courseplatform.exam.infrastructure;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.*;
import org.courseplatform.exam.domain.ExamModels.DraftInput;
import org.courseplatform.exam.domain.ExamModels.Status;

@Mapper
public interface ExamMapper {
    record ExamRow(long id, long courseId, String title, Instant opensAt, Instant endsAt,
                   int durationMinutes, boolean showSolutions, int version, Instant publishedAt,
                   Instant resultsPublishedAt, Long attemptId, Instant attemptSubmittedAt) {
        public Status status() {
            if (resultsPublishedAt != null) return Status.RESULTS_PUBLISHED;
            return publishedAt != null ? Status.PUBLISHED : Status.DRAFT;
        }
    }
    record QuestionRow(long id, long sourceQuestionId, Long sourceVersionId, BigDecimal points, String snapshot) {}
    record ListFilter(Long courseId, long actor, boolean teacher, String status) {}

    String FIELDS = """
        e.id, e.course_id, e.title, e.opens_at, e.ends_at, e.duration_minutes, e.show_solutions, e.version,
        e.published_at, e.results_published_at
        """;
    String EMPTY_ATTEMPT = ", null::bigint AS attempt_id, null::timestamptz AS attempt_submitted_at ";
    String LIST_JOINS = " FROM exam e LEFT JOIN exam_attempt a ON a.exam_id = e.id AND a.student_id = #{filter.actor} ";
    String LIST_WHERE = """
        WHERE ((#{filter.teacher} AND EXISTS (
            SELECT 1 FROM course_teacher t WHERE t.course_id = e.course_id AND t.teacher_id = #{filter.actor}
        )) OR (NOT #{filter.teacher} AND e.published_at IS NOT NULL AND EXISTS (
            SELECT 1 FROM exam_recipient r JOIN enrollment n ON n.course_id=e.course_id
                AND n.student_id=r.student_id AND n.active
            WHERE r.exam_id = e.id AND r.student_id = #{filter.actor}
        )))
        <if test="filter.courseId != null"> AND e.course_id = #{filter.courseId} </if>
        <if test="filter.status == 'DRAFT'"> AND e.published_at IS NULL </if>
        <if test="filter.status == 'PUBLISHED'"> AND e.published_at IS NOT NULL AND e.results_published_at IS NULL </if>
        <if test="filter.status == 'RESULTS_PUBLISHED'"> AND e.results_published_at IS NOT NULL </if>
        """;

    @Select("<script>SELECT " + FIELDS + ", a.id AS attempt_id, a.submitted_at AS attempt_submitted_at "
        + LIST_JOINS + LIST_WHERE + " ORDER BY e.id DESC LIMIT #{limit} OFFSET #{offset}</script>")
    List<ExamRow> list(@Param("filter") ListFilter filter, @Param("limit") int limit, @Param("offset") int offset);

    @Select("<script>SELECT count(*) FROM exam e " + LIST_WHERE + "</script>")
    long count(@Param("filter") ListFilter filter);

    @Select("SELECT " + FIELDS + EMPTY_ATTEMPT + "FROM exam e WHERE e.id = #{id}")
    ExamRow get(long id);

    // Exam writes never change its key. Allow the foreign key's KEY SHARE when a
    // concurrent save or seal already owns an attempt lock and inserts an answer.
    @Select("SELECT " + FIELDS + EMPTY_ATTEMPT + "FROM exam e WHERE e.id = #{id} FOR NO KEY UPDATE")
    ExamRow lock(long id);

    @Select(value = """
        INSERT INTO exam(course_id, created_by, title, opens_at, ends_at, duration_minutes, show_solutions)
        VALUES (#{courseId}, #{actor}, #{title}, #{input.opensAt}, #{input.endsAt},
                #{input.durationMinutes}, #{input.showSolutions}) RETURNING id
        """, affectData = true)
    long create(@Param("courseId") long courseId, @Param("actor") long actor,
                @Param("title") String title, @Param("input") DraftInput input);

    @Update("""
        UPDATE exam SET title = #{title}, opens_at = #{input.opensAt}, ends_at = #{input.endsAt},
            duration_minutes = #{input.durationMinutes}, show_solutions = #{input.showSolutions}, version = version + 1
        WHERE id = #{id} AND published_at IS NULL AND version = #{input.version}
        """)
    int update(@Param("id") long id, @Param("title") String title, @Param("input") DraftInput input);

    @Select("SELECT class_id FROM exam_class WHERE exam_id = #{id} ORDER BY class_id")
    List<Long> classIds(long id);

    @Insert("INSERT INTO exam_class(exam_id, class_id) VALUES (#{id}, #{classId})")
    void addClass(@Param("id") long id, @Param("classId") long classId);

    @Delete("DELETE FROM exam_class WHERE exam_id = #{id}")
    void clearClasses(long id);

    @Select("""
        SELECT id, source_question_id, source_version_id, points, snapshot::text AS snapshot
        FROM exam_question WHERE exam_id = #{examId} ORDER BY position
        """)
    List<QuestionRow> questions(long examId);

    @Select("""
        SELECT id, source_question_id, source_version_id, points, snapshot::text AS snapshot
        FROM exam_question WHERE exam_id = #{examId} AND id = #{questionId}
        """)
    QuestionRow question(@Param("examId") long examId, @Param("questionId") long questionId);

    @Insert("INSERT INTO exam_question(exam_id, source_question_id, position, points) VALUES (#{id}, #{sourceId}, #{position}, #{points})")
    void addQuestion(@Param("id") long id, @Param("sourceId") long sourceId, @Param("position") int position,
                     @Param("points") BigDecimal points);

    @Delete("DELETE FROM exam_question WHERE exam_id = #{id}")
    void clearQuestions(long id);

    @Update("UPDATE exam_question SET source_version_id = #{sourceVersionId}, snapshot = CAST(#{snapshot} AS jsonb) WHERE id = #{id}")
    void freezeQuestion(@Param("id") long id, @Param("sourceVersionId") long sourceVersionId,
                        @Param("snapshot") String snapshot);

    @Insert("""
        <script>INSERT INTO exam_recipient(exam_id, student_id) VALUES
        <foreach collection="students" item="student" separator=",">(#{id}, #{student})</foreach>
        </script>
        """)
    void freezeRecipients(@Param("id") long id, @Param("students") List<Long> students);

    @Select("SELECT EXISTS(SELECT 1 FROM exam_recipient WHERE exam_id = #{id} AND student_id = #{student})")
    boolean isRecipient(@Param("id") long id, @Param("student") long student);

    @Update("UPDATE exam SET published_at = #{now}, version = version + 1 WHERE id = #{id}")
    void publish(@Param("id") long id, @Param("now") Instant now);

    @Update("UPDATE exam SET results_published_at = #{now}, version = version + 1 WHERE id = #{id}")
    void publishResults(@Param("id") long id, @Param("now") Instant now);

    @Select("SELECT EXISTS(SELECT 1 FROM exam WHERE course_id = #{courseId} AND published_at IS NOT NULL AND results_published_at IS NULL)")
    boolean hasUnreleasedExam(long courseId);
}
