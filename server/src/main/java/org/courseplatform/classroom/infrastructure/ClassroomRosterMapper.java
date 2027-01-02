package org.courseplatform.classroom.infrastructure;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface ClassroomRosterMapper {
    String SELECTED = "<foreach collection='classIds' item='id' open='(' separator=',' close=')'>#{id}</foreach>";

    @Select("SELECT class_id FROM course_class WHERE course_id=#{course} ORDER BY class_id")
    List<Long> linkedClasses(long course);

    @Select("<script>SELECT id FROM teaching_class WHERE id IN " + SELECTED + " ORDER BY id FOR UPDATE</script>")
    List<Long> lockClasses(@Param("classIds") List<Long> classIds);

    @Select("<script>SELECT DISTINCT u.id FROM app_user u JOIN enrollment e ON e.student_id=u.id " +
            "JOIN class_member m ON m.student_id=u.id JOIN course_class cc ON cc.class_id=m.class_id " +
            "AND cc.course_id=e.course_id WHERE e.course_id=#{course} AND e.active AND m.active " +
            "AND u.role='STUDENT' AND u.status='ACTIVE' AND m.class_id IN " + SELECTED + " ORDER BY u.id</script>")
    List<Long> activeStudents(@Param("course") long course, @Param("classIds") List<Long> classIds);
}
