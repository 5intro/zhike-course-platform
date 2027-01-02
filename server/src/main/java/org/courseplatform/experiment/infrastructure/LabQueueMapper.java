package org.courseplatform.experiment.infrastructure;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.courseplatform.experiment.application.ExperimentModels.Kind;
import org.courseplatform.experiment.application.ExperimentModels.Status;
import org.courseplatform.experiment.application.ExperimentModels.Verdict;
import org.courseplatform.experiment.application.RunnerPort.Issue;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

@Mapper
public interface LabQueueMapper {
    record Job(long id, long experimentVersionId, Kind kind, String sourceCode, Status status, int attemptGeneration,
               String runnerToken, String leaseId, OffsetDateTime leaseUntil, OffsetDateTime nextPollAt, Issue runnerIssue) {}
    String JOB = "id,experiment_version_id,kind,source_code,status,attempt_generation,runner_token,lease_id,lease_until,next_poll_at,runner_issue";

    @Select("SELECT " + JOB + " FROM lab_submission WHERE status IN ('COMPILING','RUNNING') FOR UPDATE")
    Job active();

    @Select("SELECT " + JOB + " FROM lab_submission WHERE status='QUEUED' AND next_poll_at<=#{now} ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED")
    Job queued(OffsetDateTime now);

    @Select("SELECT " + JOB + " FROM lab_submission WHERE id=#{id} FOR UPDATE")
    Job lock(long id);

    @Update("""
            UPDATE lab_submission SET
               status=CASE WHEN status='QUEUED' THEN 'COMPILING' ELSE status END,
               lease_id=#{lease},lease_until=#{until}
            WHERE id=#{id}
            """)
    void lease(@Param("id") long id, @Param("lease") String lease, @Param("until") OffsetDateTime until);

    @Insert("""
            INSERT INTO lab_job_attempt(submission_id,generation,status,started_at)
            VALUES (#{id},#{generation},'ACTIVE',#{now})
            ON CONFLICT (submission_id,generation) DO NOTHING
            """)
    void beginAttempt(@Param("id") long id, @Param("generation") int generation, @Param("now") OffsetDateTime now);

    @Update("""
            UPDATE lab_submission SET status=#{status},runner_token=#{token,jdbcType=VARCHAR},next_poll_at=#{next},
                runner_issue=#{issue,jdbcType=VARCHAR},lease_id=NULL,lease_until=NULL WHERE id=#{id}
            """)
    void schedule(@Param("id") long id, @Param("status") Status status, @Param("token") String token,
                  @Param("next") OffsetDateTime next, @Param("issue") Issue issue);

    @Update("""
            UPDATE lab_job_attempt SET status=#{status},finished_at=#{now}
            WHERE submission_id=#{id} AND generation=#{generation} AND status='ACTIVE'
            """)
    void finishAttempt(@Param("id") long id, @Param("generation") int generation,
                       @Param("status") Status status, @Param("now") OffsetDateTime now);

    @Update("""
            UPDATE lab_submission SET attempt_generation=attempt_generation+1,status='COMPILING',
                runner_token=NULL,runner_issue=NULL,lease_id=NULL,lease_until=NULL,next_poll_at=#{next}
            WHERE id=#{id}
            """)
    void retry(@Param("id") long id, @Param("next") OffsetDateTime next);

    @Update("""
            UPDATE lab_submission SET status=#{status},verdict=#{verdict,jdbcType=VARCHAR},score=#{score,jdbcType=NUMERIC},
                run_time_ms=#{time,jdbcType=INTEGER},peak_memory_kib=#{memory,jdbcType=INTEGER},
                compile_message=#{message,jdbcType=VARCHAR},finished_at=#{now},
                runner_issue=NULL,lease_id=NULL,lease_until=NULL
            WHERE id=#{id}
            """)
    void finish(@Param("id") long id, @Param("status") Status status, @Param("verdict") Verdict verdict,
                @Param("score") BigDecimal score, @Param("time") Integer runTimeMs,
                @Param("memory") Integer memoryKiB, @Param("message") String compileMessage,
                @Param("now") OffsetDateTime now);

    @Insert("""
            INSERT INTO lab_case_result(submission_id,experiment_version_id,case_id,verdict,run_time_ms,
                peak_memory_kib,stdout,stderr)
            VALUES(#{id},#{version},#{caseId},#{verdict},#{time,jdbcType=INTEGER},#{memory,jdbcType=INTEGER},
                #{stdout,jdbcType=VARCHAR},#{stderr,jdbcType=VARCHAR})
            """)
    void result(@Param("id") long id, @Param("version") long version, @Param("caseId") long caseId,
                @Param("verdict") Verdict verdict, @Param("time") Integer time,
                @Param("memory") Integer memory, @Param("stdout") String stdout, @Param("stderr") String stderr);
}
