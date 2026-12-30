package org.courseplatform.classroom.infrastructure;

import org.apache.ibatis.annotations.*;
import java.time.OffsetDateTime;
import java.util.List;

@Mapper
public interface ImportMapper {
    record Job(long id,long actorId,long courseId,long classId,String status,String confirmKey,OffsetDateTime expiresAt) {}
    record Row(int rowNo,String studentNo,String displayName,String error,String studentId,boolean createdAccount) {}
    String FIELDS="id,actor_id,course_id,class_id,status,confirm_key,expires_at";
    @Select(value="INSERT INTO import_job(actor_id,course_id,class_id,file_hash) VALUES(#{actor},#{course},#{classId},#{hash}) RETURNING id",affectData=true)
    long create(@Param("actor") long actor,@Param("course") long course,@Param("classId") long classId,@Param("hash") String hash);
    @Insert("INSERT INTO import_row(job_id,row_no,student_no,display_name,error) VALUES(#{job},#{row},#{number},#{name},#{error})")
    void row(@Param("job") long job,@Param("row") int row,@Param("number") String number,@Param("name") String name,@Param("error") String error);
    @Select("SELECT " + FIELDS + " FROM import_job WHERE id=#{id}") Job get(long id);
    @Select("SELECT " + FIELDS + " FROM import_job WHERE id=#{id} FOR UPDATE") Job lock(long id);
    @Select("SELECT row_no,student_no,display_name,error,student_id::text,created_account FROM import_row WHERE job_id=#{id} ORDER BY row_no") List<Row> rows(long id);
    @Update("UPDATE import_row SET student_id=#{student},created_account=#{created} WHERE job_id=#{job} AND row_no=#{row}")
    void result(@Param("job") long job,@Param("row") int row,@Param("student") long student,@Param("created") boolean created);
    @Update("UPDATE import_job SET status='CONFIRMED',confirm_key=#{key},confirmed_at=now() WHERE id=#{id}") void confirm(@Param("id") long id,@Param("key") String key);
}
