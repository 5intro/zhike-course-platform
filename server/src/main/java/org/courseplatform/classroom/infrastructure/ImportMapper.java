package org.courseplatform.classroom.infrastructure;

import org.apache.ibatis.annotations.*;
import java.time.OffsetDateTime;
import java.util.List;

@Mapper
public interface ImportMapper {
    record Job(long id,long actorId,long courseId,long classId,String status,String confirmKey,OffsetDateTime expiresAt) {}
    record Row(int rowNo,String studentNo,String displayName,String error,String studentId,boolean createdAccount,boolean duplicate) {}
    String FIELDS="id,actor_id,course_id,class_id,status,confirm_key,expires_at";
    @Select(value="INSERT INTO import_job(actor_id,course_id,class_id,file_hash) VALUES(#{actor},#{course},#{classId},#{hash}) RETURNING id",affectData=true)
    long create(@Param("actor") long actor,@Param("course") long course,@Param("classId") long classId,@Param("hash") String hash);
    @Insert("INSERT INTO import_row(job_id,row_no,student_no,display_name,error) VALUES(#{job},#{row},#{number},#{name},#{error})")
    void row(@Param("job") long job,@Param("row") int row,@Param("number") String number,@Param("name") String name,@Param("error") String error);
    @Select("SELECT " + FIELDS + " FROM import_job WHERE id=#{id}") Job get(long id);
    @Select("SELECT " + FIELDS + " FROM import_job WHERE id=#{id} FOR UPDATE") Job lock(long id);
    // In a confirmed batch, only skipped rows have no resulting student link.
    @Select("""
        SELECT r.row_no,r.student_no,r.display_name,r.error,r.student_id::text,r.created_account,
          CASE WHEN j.status='CONFIRMED' THEN r.student_id IS NULL
               ELSE r.error='' AND EXISTS (
                   SELECT 1 FROM app_user u
                   JOIN class_member m ON m.student_id=u.id AND m.class_id=j.class_id AND m.active
                   JOIN enrollment e ON e.student_id=u.id AND e.course_id=j.course_id AND e.active
                   WHERE u.student_no=r.student_no AND u.display_name=r.display_name AND u.role='STUDENT'
               ) END AS duplicate
        FROM import_row r JOIN import_job j ON j.id=r.job_id
        WHERE r.job_id=#{id} ORDER BY r.row_no
        """)
    List<Row> rows(long id);
    @Update("UPDATE import_row SET student_id=#{student},created_account=#{created} WHERE job_id=#{job} AND row_no=#{row}")
    void result(@Param("job") long job,@Param("row") int row,@Param("student") long student,@Param("created") boolean created);
    @Update("UPDATE import_job SET status='CONFIRMED',confirm_key=#{key},confirmed_at=now() WHERE id=#{id}") void confirm(@Param("id") long id,@Param("key") String key);
}
