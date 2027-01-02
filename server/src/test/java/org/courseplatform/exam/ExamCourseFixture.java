package org.courseplatform.exam;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import tools.jackson.databind.ObjectMapper;

final class ExamCourseFixture {
    private final JdbcTemplate sql;
    private final PasswordEncoder encoder;
    private final int port;
    private final ObjectMapper json;

    ExamCourseFixture(JdbcTemplate sql, PasswordEncoder encoder, int port, ObjectMapper json) {
        this.sql = sql;
        this.encoder = encoder;
        this.port = port;
        this.json = json;
    }

    Classroom classInOpenCourse() throws Exception {
        var teacher = account("teacher", "TEACHER");
        var student = account("student", "STUDENT");
        String course = openCourse(teacher, "D/E integrated course");
        long classId = sql.queryForObject("""
            INSERT INTO teaching_class(name, grade, major, head_teacher_id, founded_on)
            VALUES ('D/E integrated class','1','CS',?,current_date) RETURNING id
            """, Long.class, teacher.id());
        sql.update("INSERT INTO course_class(course_id,class_id) VALUES(?,?)", Long.valueOf(course), classId);
        sql.update("INSERT INTO enrollment(course_id,student_id) VALUES (?,?)", Long.valueOf(course), student.id());
        sql.update("INSERT INTO class_member(class_id,student_id) VALUES (?,?)", classId, student.id());
        return new Classroom(session(teacher), session(student), teacher, course, Long.toString(classId));
    }

    ExamHttpClient session(Account account) throws Exception {
        return new ExamHttpClient(port, json).login(account.login(), account.secret());
    }

    Account account(String prefix, String role) {
        String login = prefix + UUID.randomUUID().toString().substring(0, 12);
        String secret = UUID.randomUUID().toString();
        long id = sql.queryForObject("""
            INSERT INTO app_user(login_name, student_no, display_name, password_hash, role, status, must_change_password)
            VALUES (?, ?, ?, ?, ?, 'ACTIVE', false) RETURNING id
            """, Long.class, login, "STUDENT".equals(role) ? login : null, login, encoder.encode(secret), role);
        return new Account(id, login, secret);
    }

    String openCourse(Account teacher, String title) {
        String code = "DE-" + UUID.randomUUID().toString().substring(0, 12);
        long id = sql.queryForObject("INSERT INTO course(code,term,title,status) VALUES(?,'T',?,'OPEN') RETURNING id",
            Long.class, code, title);
        sql.update("INSERT INTO course_teacher(course_id,teacher_id) VALUES (?,?)", id, teacher.id());
        return Long.toString(id);
    }

    record Account(long id, String login, String secret) {}
    record Classroom(ExamHttpClient teacher, ExamHttpClient student, Account teacherAccount,
                     String course, String classId) {}
}
