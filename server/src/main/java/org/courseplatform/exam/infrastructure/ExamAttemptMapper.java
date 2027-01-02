package org.courseplatform.exam.infrastructure;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.annotations.*;
import org.courseplatform.exam.domain.ExamModels.SubmitReason;

@Mapper
public interface ExamAttemptMapper {
    record AttemptRow(long id, long examId, long studentId, Instant startedAt, Instant deadlineAt,
                      Instant submittedAt, SubmitReason submitReason, BigDecimal totalScore) {}
    record AnswerRow(long questionId, String answer, int version, Instant savedAt, BigDecimal score) {}
    record RosterRow(Long id, long studentId, String studentName, String studentNo, Instant startedAt,
                     Instant submittedAt, BigDecimal totalScore) {}
    record Counts(long expected, long participated, long inProgress, long pending, long graded,
                  BigDecimal average, BigDecimal passRate,
                  long under60, long under70, long under80, long under90, long atLeast90) {}

    String ATTEMPT = "SELECT id, exam_id, student_id, started_at, deadline_at, submitted_at, submit_reason, total_score FROM exam_attempt ";

    @Select(ATTEMPT + "WHERE exam_id = #{examId} AND student_id = #{student}")
    AttemptRow find(@Param("examId") long examId, @Param("student") long student);

    @Select(ATTEMPT + "WHERE id = #{id} AND student_id = #{student} FOR UPDATE")
    AttemptRow lockOwn(@Param("id") long id, @Param("student") long student);

    @Select(ATTEMPT + "WHERE id = #{id} AND exam_id = #{examId} FOR UPDATE")
    AttemptRow lockForGrading(@Param("id") long id, @Param("examId") long examId);

    @Select(ATTEMPT + "WHERE id = #{id}")
    AttemptRow get(long id);

    @Select(value = """
        INSERT INTO exam_attempt(exam_id, student_id, started_at, deadline_at)
        VALUES(#{examId}, #{studentId}, #{started}, #{deadline}) RETURNING id
        """, affectData = true)
    long create(@Param("examId") long examId, @Param("studentId") long studentId,
                @Param("started") Instant started, @Param("deadline") Instant deadline);

    @Select("""
        SELECT id FROM exam_attempt
        WHERE submitted_at IS NULL AND deadline_at <= #{now}
        ORDER BY deadline_at, id LIMIT 25
        """)
    List<Long> expiredIds(Instant now);

    @Select(ATTEMPT + "WHERE id = #{id} AND submitted_at IS NULL FOR UPDATE SKIP LOCKED")
    AttemptRow lockExpired(long id);

    @Update("""
        UPDATE exam_attempt SET submitted_at = #{submitted}, submit_reason = #{reason}, total_score = #{score}
        WHERE id = #{id} AND submitted_at IS NULL
        """)
    int seal(@Param("id") long id, @Param("submitted") Instant submitted, @Param("reason") SubmitReason reason,
             @Param("score") BigDecimal score);

    @Select("""
        SELECT question_id, answer::text AS answer, version, saved_at, score
        FROM exam_answer WHERE attempt_id = #{attemptId} ORDER BY question_id
        """)
    List<AnswerRow> answers(long attemptId);

    @Insert("""
        INSERT INTO exam_answer(exam_id, attempt_id, question_id, answer, version, saved_at)
        VALUES(#{examId}, #{attemptId}, #{questionId}, CAST(#{answer} AS jsonb), 1, #{now})
        ON CONFLICT (attempt_id, question_id) DO NOTHING
        """)
    int insertAnswer(@Param("examId") long examId, @Param("attemptId") long attemptId,
                     @Param("questionId") long questionId, @Param("answer") String answer,
                     @Param("now") Instant now);

    @Update("""
        UPDATE exam_answer SET answer = CAST(#{answer} AS jsonb), version = version + 1, saved_at = #{now}
        WHERE attempt_id = #{attemptId} AND question_id = #{questionId} AND version = #{version}
        """)
    int updateAnswer(@Param("attemptId") long attemptId, @Param("questionId") long questionId,
                     @Param("answer") String answer, @Param("version") int version, @Param("now") Instant now);

    @Insert("""
        INSERT INTO exam_answer(exam_id, attempt_id, question_id, score)
        VALUES (#{examId}, #{attemptId}, #{questionId}, #{score})
        ON CONFLICT (attempt_id, question_id) DO UPDATE SET score = EXCLUDED.score
        """)
    void setScore(@Param("examId") long examId, @Param("attemptId") long attemptId,
                  @Param("questionId") long questionId, @Param("score") BigDecimal score);

    @Select("SELECT CASE WHEN count(*) FILTER(WHERE score IS NULL) > 0 THEN null ELSE sum(score) END FROM exam_answer WHERE attempt_id = #{id}")
    BigDecimal summedScore(long id);

    @Update("UPDATE exam_attempt SET total_score = #{score} WHERE id = #{id}")
    void updateTotal(@Param("id") long id, @Param("score") BigDecimal score);

    @Insert("""
        INSERT INTO exam_grade_revision(attempt_id, question_id, grader_id, old_score, new_score, reason, graded_at)
        VALUES(#{attemptId}, #{questionId}, #{actor}, #{oldScore}, #{score}, #{reason}, #{now})
        """)
    void addRevision(@Param("attemptId") long attemptId, @Param("questionId") long questionId,
                     @Param("actor") long actor, @Param("oldScore") BigDecimal oldScore,
                     @Param("score") BigDecimal score, @Param("reason") String reason, @Param("now") Instant now);

    String ROSTER = """
        SELECT a.id, r.student_id, u.display_name AS student_name, u.student_no, a.started_at,
            a.submitted_at, a.total_score
        FROM exam_recipient r
        JOIN app_user u ON u.id = r.student_id
        LEFT JOIN exam_attempt a ON a.exam_id = r.exam_id AND a.student_id = r.student_id
        WHERE r.exam_id = #{examId} AND a.id IS NOT NULL
        """;

    @Select(ROSTER + " ORDER BY u.student_no, r.student_id LIMIT #{limit} OFFSET #{offset}")
    List<RosterRow> roster(@Param("examId") long examId, @Param("limit") int limit, @Param("offset") int offset);

    @Select(ROSTER + " AND a.id = #{attemptId}")
    RosterRow graderSummary(@Param("examId") long examId, @Param("attemptId") long attemptId);

    @Select("SELECT count(*) FROM exam_attempt WHERE exam_id = #{id}")
    long attemptCount(long id);

    @Select("SELECT EXISTS(SELECT 1 FROM exam_attempt WHERE exam_id = #{id} AND total_score IS NULL)")
    boolean hasUnfinished(long id);

    @Select("""
        SELECT count(*) AS expected, count(a.id) AS participated,
            count(a.id) FILTER (WHERE a.submitted_at IS NULL) AS in_progress,
            count(a.id) FILTER (WHERE a.submitted_at IS NOT NULL AND a.total_score IS NULL) AS pending,
            count(a.total_score) AS graded, round(avg(a.total_score), 2) AS average,
            round(100.0 * count(*) FILTER (WHERE a.total_score >= 60) / nullif(count(a.total_score), 0), 2) AS pass_rate,
            count(*) FILTER (WHERE a.total_score < 60) AS under60,
            count(*) FILTER (WHERE a.total_score >= 60 AND a.total_score < 70) AS under70,
            count(*) FILTER (WHERE a.total_score >= 70 AND a.total_score < 80) AS under80,
            count(*) FILTER (WHERE a.total_score >= 80 AND a.total_score < 90) AS under90,
            count(*) FILTER (WHERE a.total_score >= 90) AS at_least90
        FROM exam_recipient r
        LEFT JOIN exam_attempt a ON a.exam_id = r.exam_id AND a.student_id = r.student_id
        WHERE r.exam_id = #{id}
        """)
    Counts counts(long id);
}
