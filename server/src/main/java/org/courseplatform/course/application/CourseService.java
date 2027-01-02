package org.courseplatform.course.application;

import org.courseplatform.course.api.*;
import org.courseplatform.course.infrastructure.CourseMapper;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.jsoup.Jsoup;
import org.jsoup.safety.Safelist;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CourseService implements CoursePort {
    private final CourseMapper courses; private final CourseActivityPort activity; private final AuditLog audit;
    public CourseService(CourseMapper courses, CourseActivityPort activity, AuditLog audit) { this.courses=courses; this.activity=activity; this.audit=audit; }
    public CourseView visible(long id) {
        var actor=CurrentUser.get(); var c=courses.byId(id); if(c==null) throw ApiException.missing();
        boolean teacher=actor.role().equals("TEACHER") && courses.isTeacher(id,actor.id());
        boolean student=actor.role().equals("STUDENT") && !c.status().equals("DRAFT") && courses.isStudent(id,actor.id());
        if(!teacher && !student) throw ApiException.missing(); return c;
    }
    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.MANDATORY)
    public CourseView visibleForUpdate(long id) {
        visible(id);
        if (courses.lock(id) == null) throw ApiException.missing();
        return visible(id);
    }
    public CourseView requireTeacher(long id, boolean lock) {
        var actor=CurrentUser.get(); actor.require("TEACHER");
        if(!courses.isTeacher(id,actor.id())) throw ApiException.missing();
        if(lock && courses.lock(id)==null) throw ApiException.missing();
        var c=courses.byId(id); if(c==null) throw ApiException.missing(); return c;
    }
    public PageResult<CourseView> list(int page,int size,String query) {
        var actor=CurrentUser.get(); int offset=PageResult.offset(page,size);
        if(query.length()>120) throw ApiException.invalid("搜索内容过长");
        return new PageResult<>(courses.list(actor.id(),actor.role(),query,size,offset),courses.count(actor.id(),actor.role(),query),page,size);
    }
    @Transactional public CourseView create(String code,String term,String title,String intro,String syllabus) {
        var actor=CurrentUser.get(); actor.require("TEACHER");
        long id=courses.create(code.strip(),term.strip(),title.strip(),intro.strip(),clean(syllabus)); courses.assign(id,actor.id());
        audit.record(actor.id(),"COURSE_CREATED","COURSE",Long.toString(id),"创建草稿"); return courses.byId(id);
    }
    @Transactional public CourseView update(long id,String code,String term,String title,String intro,String syllabus,int version) {
        var c=requireTeacher(id,true); if(c.status().equals("ARCHIVED")) throw ApiException.conflict("归档课程只读");
        if(courses.update(id,code.strip(),term.strip(),title.strip(),intro.strip(),clean(syllabus),version)!=1) throw ApiException.conflict("课程已被其他页面修改，请刷新");
        audit.record(CurrentUser.get().id(),"COURSE_UPDATED","COURSE",Long.toString(id),"更新课程资料"); return courses.byId(id);
    }
    @Transactional public CourseView open(long id) {
        var c=requireTeacher(id,true); if(c.status().equals("OPEN")) return c;
        if(!c.status().equals("DRAFT")) throw ApiException.conflict("只能开放草稿课程");
        courses.status(id,"OPEN"); audit.record(CurrentUser.get().id(),"COURSE_OPENED","COURSE",Long.toString(id),"开放课程"); return courses.byId(id);
    }
    @Transactional public CourseView archive(long id) {
        var c=requireTeacher(id,true); if(c.status().equals("ARCHIVED")) return c;
        if(!c.status().equals("OPEN")) throw ApiException.conflict("只能归档开放课程");
        var blockers=activity.blockers(id); if(!blockers.isEmpty()) throw ApiException.conflict("尚有未完成事项：" + String.join("、",blockers));
        courses.status(id,"ARCHIVED"); audit.record(CurrentUser.get().id(),"COURSE_ARCHIVED","COURSE",Long.toString(id),"只读归档"); return courses.byId(id);
    }
    @Transactional public void delete(long id) {
        var c=requireTeacher(id,true);
        if(!c.status().equals("DRAFT") || courses.references(id)>0) throw ApiException.conflict("只有没有关联记录的草稿可删除，请使用归档");
        courses.removeTeachers(id); courses.delete(id); audit.record(CurrentUser.get().id(),"COURSE_DELETED","COURSE",Long.toString(id),"删除空草稿");
    }
    static String clean(String html) { return Jsoup.clean(html, Safelist.basic().removeTags("a")); }
}
