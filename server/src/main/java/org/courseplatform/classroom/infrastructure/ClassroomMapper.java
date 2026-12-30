package org.courseplatform.classroom.infrastructure;

import org.apache.ibatis.annotations.*;
import org.courseplatform.classroom.api.ClassView;
import java.time.LocalDate;
import java.util.List;

@Mapper
public interface ClassroomMapper {
    record Member(String id,String studentNo,String displayName,String status) {}
    String FIELDS="c.id::text,c.name,c.grade,c.major,u.display_name AS head_teacher_name,c.founded_on,(SELECT count(*) FROM class_member m WHERE m.class_id=c.id AND m.active) AS student_count";
    @Select("SELECT " + FIELDS + " FROM teaching_class c JOIN app_user u ON u.id=c.head_teacher_id WHERE c.head_teacher_id=#{teacher} AND (#{grade}='' OR c.grade=#{grade}) ORDER BY c.grade DESC,c.id DESC LIMIT #{limit} OFFSET #{offset}")
    List<ClassView> list(@Param("teacher") long teacher,@Param("grade") String grade,@Param("limit") int limit,@Param("offset") int offset);
    @Select("SELECT count(*) FROM teaching_class WHERE head_teacher_id=#{teacher} AND (#{grade}='' OR grade=#{grade})") long count(@Param("teacher") long teacher,@Param("grade") String grade);
    @Select("SELECT " + FIELDS + " FROM teaching_class c JOIN app_user u ON u.id=c.head_teacher_id WHERE c.id=#{id}") ClassView detail(long id);
    @Select("SELECT head_teacher_id FROM teaching_class WHERE id=#{id}") Long owner(long id);
    @Select("SELECT id FROM teaching_class WHERE id=#{id} FOR UPDATE") Long lock(long id);
    @Select(value="INSERT INTO teaching_class(name,grade,major,head_teacher_id,founded_on) VALUES(#{name},#{grade},#{major},#{teacher},#{founded}) RETURNING id",affectData=true)
    long create(@Param("name") String name,@Param("grade") String grade,@Param("major") String major,@Param("teacher") long teacher,@Param("founded") LocalDate founded);
    @Select("SELECT u.id::text,u.student_no,u.display_name,u.status FROM class_member m JOIN app_user u ON u.id=m.student_id WHERE m.class_id=#{id} AND m.active ORDER BY u.student_no LIMIT #{limit} OFFSET #{offset}")
    List<Member> members(@Param("id") long id,@Param("limit") int limit,@Param("offset") int offset);
    @Select("SELECT count(*) FROM class_member WHERE class_id=#{id} AND active") long memberCount(long id);
    @Insert("INSERT INTO class_member(class_id,student_id) VALUES(#{classId},#{student}) ON CONFLICT(class_id,student_id) DO UPDATE SET active=true,left_at=NULL") void add(@Param("classId") long classId,@Param("student") long student);
    @Update("UPDATE class_member SET active=false,left_at=now() WHERE class_id=#{classId} AND student_id=#{student} AND active") int remove(@Param("classId") long classId,@Param("student") long student);
    @Select("SELECT course_id FROM course_class WHERE class_id=#{id} ORDER BY course_id") List<Long> courseIds(long id);
    @Select("SELECT " + FIELDS + " FROM teaching_class c JOIN app_user u ON u.id=c.head_teacher_id JOIN course_class cc ON cc.class_id=c.id WHERE cc.course_id=#{id} ORDER BY c.id") List<ClassView> courseClasses(long id);
    @Select("SELECT EXISTS(SELECT 1 FROM course_class WHERE course_id=#{course} AND class_id=#{classId})") boolean linked(@Param("course") long course,@Param("classId") long classId);
    @Insert("INSERT INTO course_class(course_id,class_id) VALUES(#{course},#{classId}) ON CONFLICT DO NOTHING") void link(@Param("course") long course,@Param("classId") long classId);
    @Insert("INSERT INTO enrollment(course_id,student_id) SELECT #{course},student_id FROM class_member WHERE class_id=#{classId} AND active ON CONFLICT(course_id,student_id) DO UPDATE SET active=true,left_at=NULL")
    void enrollClass(@Param("course") long course,@Param("classId") long classId);
    @Insert("INSERT INTO enrollment(course_id,student_id) VALUES(#{course},#{student}) ON CONFLICT(course_id,student_id) DO UPDATE SET active=true,left_at=NULL") void enroll(@Param("course") long course,@Param("student") long student);
}
