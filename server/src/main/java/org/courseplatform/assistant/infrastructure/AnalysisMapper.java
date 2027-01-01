package org.courseplatform.assistant.infrastructure;

import org.apache.ibatis.annotations.*;

@Mapper
public interface AnalysisMapper {
    @Select("""
        SELECT answer FROM ai_assignment_analysis
        WHERE assignment_id = #{id} AND student_id = #{studentId} AND version_no = #{version}
        """)
    String find(@Param("id") long id, @Param("studentId") long studentId, @Param("version") int version);

    @Insert("""
        INSERT INTO ai_assignment_analysis(assignment_id, student_id, version_no, answer)
        VALUES (#{id}, #{studentId}, #{version}, #{answer})
        ON CONFLICT (assignment_id, student_id, version_no) DO NOTHING
        """)
    void save(@Param("id") long id, @Param("studentId") long studentId, @Param("version") int version, @Param("answer") String answer);
}
