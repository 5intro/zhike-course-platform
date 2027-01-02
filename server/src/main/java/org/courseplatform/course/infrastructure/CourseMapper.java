package org.courseplatform.course.infrastructure;

import org.apache.ibatis.annotations.*;
import org.courseplatform.course.api.CourseView;
import java.util.List;

@Mapper
public interface CourseMapper {
    String FIELDS = "c.id::text,c.code,c.term,c.title,c.intro,c.syllabus,c.status,c.version, (SELECT string_agg(u.display_name, ', ' ORDER BY u.id) FROM course_teacher ct JOIN app_user u ON u.id=ct.teacher_id WHERE ct.course_id=c.id) AS teacher_names";
    String VISIBLE = "((#{role}='TEACHER' AND EXISTS(SELECT 1 FROM course_teacher t WHERE t.course_id=c.id AND t.teacher_id=#{user})) OR (#{role}='STUDENT' AND c.status IN ('OPEN','ARCHIVED') AND EXISTS(SELECT 1 FROM enrollment e WHERE e.course_id=c.id AND e.student_id=#{user} AND e.active)))";
    @Select("SELECT " + FIELDS + " FROM course c WHERE c.id=#{id}") CourseView byId(long id);
    // A lock wait can outlive the result of an authorization read in this session.
    @Select("SELECT id FROM course WHERE id=#{id} FOR UPDATE")
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    Long lock(long id);
    @Select("SELECT EXISTS(SELECT 1 FROM course_teacher WHERE course_id=#{course} AND teacher_id=#{teacher})")
    boolean isTeacher(@Param("course") long course, @Param("teacher") long teacher);
    @Select("SELECT EXISTS(SELECT 1 FROM enrollment WHERE course_id=#{course} AND student_id=#{student} AND active)")
    boolean isStudent(@Param("course") long course, @Param("student") long student);
    @Select("SELECT " + FIELDS + " FROM course c WHERE " + VISIBLE + " AND c.title ILIKE '%' || #{q} || '%' ORDER BY c.id DESC LIMIT #{limit} OFFSET #{offset}")
    List<CourseView> list(@Param("user") long user,@Param("role") String role,@Param("q") String q,@Param("limit") int limit,@Param("offset") int offset);
    @Select("SELECT count(*) FROM course c WHERE " + VISIBLE + " AND c.title ILIKE '%' || #{q} || '%'")
    long count(@Param("user") long user,@Param("role") String role,@Param("q") String q);
    @Select(value="INSERT INTO course(code,term,title,intro,syllabus) VALUES(#{code},#{term},#{title},#{intro},#{syllabus}) RETURNING id", affectData=true)
    long create(@Param("code") String code,@Param("term") String term,@Param("title") String title,@Param("intro") String intro,@Param("syllabus") String syllabus);
    @Insert("INSERT INTO course_teacher(course_id,teacher_id) VALUES(#{course},#{teacher})") void assign(@Param("course") long course,@Param("teacher") long teacher);
    @Update("UPDATE course SET code=#{code},term=#{term},title=#{title},intro=#{intro},syllabus=#{syllabus},version=version+1 WHERE id=#{id} AND version=#{version}")
    int update(@Param("id") long id,@Param("code") String code,@Param("term") String term,@Param("title") String title,@Param("intro") String intro,@Param("syllabus") String syllabus,@Param("version") int version);
    @Update("UPDATE course SET status=#{status},version=version+1 WHERE id=#{id}") void status(@Param("id") long id,@Param("status") String status);
    @Select("SELECT (SELECT count(*) FROM course_class WHERE course_id=#{id}) + (SELECT count(*) FROM enrollment WHERE course_id=#{id}) + (SELECT count(*) FROM import_job WHERE course_id=#{id})") long references(long id);
    @Delete("DELETE FROM course_teacher WHERE course_id=#{id}") void removeTeachers(long id);
    @Delete("DELETE FROM course WHERE id=#{id}") void delete(long id);
}
