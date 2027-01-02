package org.courseplatform.assignment.infrastructure;

import java.util.List;
import java.util.UUID;
import org.apache.ibatis.annotations.*;
import org.courseplatform.assignment.application.AssignmentModels.Submission;

@Mapper
public interface SubmissionMapper {
    String FIELDS = "submission_no, assignment_version_no, body, submitted_at";
    String OWNED = " FROM assignment_submission WHERE assignment_id = #{id} AND student_id = #{studentId} ";

    @Select("""
        SELECT published_version FROM assignment
        WHERE course_id = #{courseId} AND id = #{id} FOR SHARE
        """)
    Integer lockPublishedVersion(@Param("courseId") long courseId, @Param("id") long id);

    @Select("SELECT student_id FROM assignment_recipient WHERE assignment_id = #{id} AND student_id = #{studentId} FOR UPDATE")
    Long lockRecipient(@Param("id") long id, @Param("studentId") long studentId);

    @Select("SELECT EXISTS (SELECT 1 FROM assignment_recipient WHERE assignment_id = #{id} AND student_id = #{studentId})")
    boolean isRecipient(@Param("id") long id, @Param("studentId") long studentId);

    @Select("SELECT " + FIELDS + OWNED + "AND request_key = #{key}")
    Submission findReplay(@Param("id") long id, @Param("studentId") long studentId, @Param("key") UUID key);

    @Select("SELECT coalesce(max(submission_no), 0) + 1" + OWNED)
    int nextNumber(@Param("id") long id, @Param("studentId") long studentId);

    @Insert("""
        INSERT INTO assignment_submission(assignment_id, student_id, submission_no, assignment_version_no, request_key, body, submitted_at)
        VALUES (#{id}, #{studentId}, #{s.submissionNo}, #{s.assignmentVersionNo}, #{key}, #{s.body}, #{s.submittedAt})
        """)
    void insert(@Param("id") long id, @Param("studentId") long studentId, @Param("key") UUID key, @Param("s") Submission s);

    @Select("SELECT " + FIELDS + OWNED + "ORDER BY submission_no DESC LIMIT #{limit} OFFSET #{offset}")
    List<Submission> history(@Param("id") long id, @Param("studentId") long studentId, @Param("limit") int limit, @Param("offset") int offset);

    @Select("SELECT count(*)" + OWNED)
    long count(@Param("id") long id, @Param("studentId") long studentId);
}
