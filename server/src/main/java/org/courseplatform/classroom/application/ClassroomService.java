package org.courseplatform.classroom.application;

import org.courseplatform.classroom.api.ClassView;
import org.courseplatform.classroom.infrastructure.ClassroomMapper;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.identity.api.IdentityPort;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.AcademicOptions;
import org.courseplatform.platform.web.PageResult;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.LocalDate;
import java.time.Clock;
import java.time.ZoneId;
import java.util.List;

@Service
public class ClassroomService {
    private final ClassroomMapper classes; private final CoursePort courses; private final IdentityPort identities; private final AuditLog audit;private final Clock clock;
    public ClassroomService(ClassroomMapper classes,CoursePort courses,IdentityPort identities,AuditLog audit,Clock clock) { this.classes=classes;this.courses=courses;this.identities=identities;this.audit=audit;this.clock=clock; }
    public void requireOwner(long id) {
        var actor=CurrentUser.get(); actor.require("TEACHER"); Long owner=classes.owner(id);
        if(owner==null || owner!=actor.id()) throw ApiException.missing();
    }
    public PageResult<ClassView> list(int page,int size,String grade) {
        var actor=CurrentUser.get();actor.require("TEACHER"); int offset=PageResult.offset(page,size);
        if(grade.length()>20) throw ApiException.invalid("年级格式不正确");
        return new PageResult<>(classes.list(actor.id(),grade,size,offset),classes.count(actor.id(),grade),page,size);
    }
    public ClassView detail(long id) { requireOwner(id);return classes.detail(id); }
    public PageResult<ClassroomMapper.Member> members(long id,int page,int size) { requireOwner(id);int offset=PageResult.offset(page,size);return new PageResult<>(classes.members(id,size,offset),classes.memberCount(id),page,size); }
    @Transactional public ClassView create(String name,String grade,String major,LocalDate founded) {
        if(founded.isAfter(LocalDate.now(clock.withZone(ZoneId.of("Asia/Shanghai"))))) throw ApiException.invalid("成立日期不能晚于今天");
        var actor=CurrentUser.get();actor.require("TEACHER"); var options = AcademicOptions.forDate(LocalDate.now(clock.withZone(ZoneId.of("Asia/Shanghai"))));
        if (!options.grades().contains(grade) || !options.majors().contains(major))
            throw ApiException.invalid("请从目录选择年级和专业");
        long id=classes.create(name.strip(),grade.strip(),major.strip(),actor.id(),founded);
        audit.record(actor.id(),"CLASS_CREATED","CLASS",Long.toString(id),"创建班级");return classes.detail(id);
    }
    @Transactional public void add(long id,String number) {
        requireOwner(id);var student=identities.findStudent(number);if(student==null) throw ApiException.invalid("学号不存在，请通过名单导入创建账号");
        var linked=classes.courseIds(id);
        var editable=linked.stream().filter(courseId -> !courses.requireTeacher(courseId,true).status().equals("ARCHIVED")).toList();
        classes.lock(id);if(!classes.courseIds(id).equals(linked)) throw ApiException.conflict("关联课程刚发生变化，请重试");
        classes.add(id,student.id());for(long course:editable) classes.enroll(course,student.id());
        audit.record(CurrentUser.get().id(),"MEMBER_ADDED","CLASS",Long.toString(id),"关联已有学生 " + student.id());
    }
    @Transactional public void remove(long id,long student) {
        requireOwner(id);classes.lock(id);classes.remove(id,student);
        audit.record(CurrentUser.get().id(),"MEMBER_REMOVED","CLASS",Long.toString(id),"移除班级成员；保留选课和历史 " + student);
    }
    public List<ClassView> courseClasses(long id) { courses.visible(id);return classes.courseClasses(id); }
    public List<CourseView> classCourses(long id) { requireOwner(id);return classes.courseIds(id).stream().map(courses::visible).toList(); }
    @Transactional public void link(long course,long classId) {
        if(courses.requireTeacher(course,true).status().equals("ARCHIVED")) throw ApiException.conflict("归档课程只读");
        requireOwner(classId);classes.lock(classId);classes.link(course,classId);classes.enrollClass(course,classId);
        audit.record(CurrentUser.get().id(),"CLASS_LINKED","COURSE",Long.toString(course),"关联班级 " + classId);
    }
}
