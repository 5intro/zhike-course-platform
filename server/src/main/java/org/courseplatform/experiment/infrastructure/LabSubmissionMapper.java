package org.courseplatform.experiment.infrastructure;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.courseplatform.experiment.application.ExperimentModels.CaseResult;
import org.courseplatform.experiment.application.ExperimentModels.Grade;
import org.courseplatform.experiment.application.ExperimentModels.Kind;
import org.courseplatform.experiment.application.ExperimentModels.Status;
import org.courseplatform.experiment.application.ExperimentModels.Verdict;
import org.courseplatform.experiment.application.RunnerPort.Issue;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

@Mapper
public interface LabSubmissionMapper {
    record Row(long id, long experimentId, long experimentVersionId, long studentId,
               String studentName, String studentNo, Kind kind, Status status, Verdict verdict, BigDecimal score,
               OffsetDateTime createdAt, OffsetDateTime finishedAt, String compileMessage, Integer runTimeMs,
               Integer peakMemoryKiB, String sourceCode, Long rejudgedFromId, String rejudgeReason, Issue runnerIssue) {}

    record VersionReference(long experimentId, long experimentVersionId, Kind kind) {}

    String FIELDS = """
            s.id,s.experiment_id,s.experiment_version_id,s.student_id,u.display_name AS student_name,u.student_no,
            s.kind,s.status,s.verdict,s.score,s.created_at,s.finished_at,
            s.run_time_ms,s.peak_memory_kib,s.rejudged_from_id,s.rejudge_reason,s.runner_issue
            """;

    String EFFECTIVE = """
            s.kind='FORMAL' AND s.status='COMPLETED' AND NOT EXISTS(
                SELECT 1 FROM lab_submission child WHERE child.rejudged_from_id=s.id AND child.status='COMPLETED'
            )
            """;

    String HISTORY = """
            FROM lab_submission s JOIN app_user u ON u.id=s.student_id
            WHERE s.experiment_id=#{experiment} AND (#{student,jdbcType=BIGINT} IS NULL OR s.student_id=#{student,jdbcType=BIGINT})
            AND (#{kind,jdbcType=VARCHAR} IS NULL OR s.kind=#{kind,jdbcType=VARCHAR})
            """;

    String GRADE_ROSTER = """
            SELECT DISTINCT r.student_id FROM experiment_recipient r
            JOIN experiment_version v ON v.id=r.version_id WHERE v.experiment_id=#{experiment}
            """;

    @Select("SELECT " + FIELDS + ",s.source_code,s.compile_message FROM lab_submission s " +
            "JOIN app_user u ON u.id=s.student_id WHERE s.id=#{id}")
    Row find(long id);

    @Select("SELECT experiment_id,experiment_version_id,kind FROM lab_submission WHERE id=#{id}")
    VersionReference versionReference(long id);

    @Select("SELECT " + FIELDS + ",NULL::text AS source_code,NULL::text AS compile_message " + HISTORY +
            " ORDER BY s.id DESC LIMIT #{limit} OFFSET #{offset}")
    List<Row> history(@Param("experiment") long experiment, @Param("student") Long student,
                      @Param("kind") Kind kind, @Param("limit") int limit, @Param("offset") int offset);

    @Select("SELECT count(*) " + HISTORY)
    long count(@Param("experiment") long experiment, @Param("student") Long student, @Param("kind") Kind kind);

    @Select("SELECT EXISTS(SELECT 1 FROM experiment_recipient r JOIN experiment_version v ON v.id=r.version_id " +
            "WHERE v.experiment_id=#{experiment} AND r.student_id=#{student})")
    boolean wasRecipient(@Param("experiment") long experiment, @Param("student") long student);

    @Select("SELECT max(score) FROM lab_submission s WHERE s.experiment_id=#{experiment} AND s.student_id=#{student} AND " +
            EFFECTIVE)
    BigDecimal highest(@Param("experiment") long experiment, @Param("student") long student);

    @Select("""
            SELECT r.case_id::text AS case_id,c.case_number,r.verdict,r.run_time_ms,r.peak_memory_kib,
                CASE WHEN c.visibility='PUBLIC' THEN r.stdout END AS stdout,
                CASE WHEN c.visibility='PUBLIC' THEN r.stderr END AS stderr
            FROM lab_case_result r JOIN experiment_case c ON c.id=r.case_id
            WHERE r.submission_id=#{submission} ORDER BY c.case_number
            """)
    List<CaseResult> results(long submission);

    @Select("SELECT id FROM lab_queue_gate WHERE id=1 FOR UPDATE")
    int lockGate();

    @Select("SELECT count(*) FROM lab_submission WHERE status='QUEUED'")
    int queuedCount();

    @Select("""
            SELECT EXISTS(SELECT 1 FROM lab_submission
                WHERE student_id=#{student} AND status IN ('QUEUED','COMPILING','RUNNING'))
            """)
    boolean inflight(long student);

    @Select("""
            SELECT EXISTS(SELECT 1 FROM lab_submission
                WHERE rejudged_from_id=#{id} AND status NOT IN ('INFRA_FAILED','CANCELLED'))
            """)
    boolean hasReplacement(long id);

    @Select(value = """
            INSERT INTO lab_submission(experiment_id,experiment_version_id,student_id,kind,language,source_code,
                rejudged_from_id,rejudge_reason,rejudge_actor_id)
            VALUES(#{experiment},#{version},#{student},#{kind},'c',#{source},#{old,jdbcType=BIGINT},
                #{reason,jdbcType=VARCHAR},#{actor,jdbcType=BIGINT})
            RETURNING id
            """, affectData = true)
    long enqueue(@Param("experiment") long experiment, @Param("version") long version, @Param("student") long student,
                 @Param("kind") Kind kind, @Param("source") String source, @Param("old") Long old,
                 @Param("reason") String reason, @Param("actor") Long actor);

    @Select("SELECT count(*) FROM (" + GRADE_ROSTER + ") roster")
    long gradeCount(long experiment);

    @Select("""
            SELECT u.id::text AS student_id,u.display_name AS student_name,u.student_no,
                (SELECT max(score) FROM lab_submission s WHERE s.experiment_id=#{experiment}
                  AND s.student_id=u.id AND
            """ + EFFECTIVE + """
                ) AS highest_score,
                (SELECT score FROM lab_submission s WHERE s.experiment_id=#{experiment}
                  AND s.student_id=u.id AND s.kind='FORMAL' ORDER BY s.id DESC LIMIT 1) AS latest_score,
                (SELECT count(*) FROM lab_submission s WHERE s.experiment_id=#{experiment}
                  AND s.student_id=u.id AND s.kind='FORMAL') AS submission_count
            FROM (
            """ + GRADE_ROSTER + """
            ) roster JOIN app_user u ON u.id=roster.student_id
            ORDER BY u.student_no,u.id LIMIT #{limit} OFFSET #{offset}
            """)
    List<Grade> grades(@Param("experiment") long experiment, @Param("limit") int limit, @Param("offset") int offset);
}
