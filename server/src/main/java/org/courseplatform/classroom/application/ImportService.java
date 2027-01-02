package org.courseplatform.classroom.application;

import org.courseplatform.classroom.infrastructure.*;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.identity.api.IdentityPort;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.*;
import java.util.concurrent.Semaphore;

@Service
public class ImportService {
    public record InitialCredential(String studentNo,String displayName,String initialPassword) {}
    public record Preview(String id,String status,String courseId,String classId,List<ImportMapper.Row> rows,boolean canConfirm) {}
    public record Result(String id,int total,int createdAccounts,int skipped,boolean replayed,List<InitialCredential> initialCredentials) {}
    private final ImportMapper imports;private final ClassroomMapper classes;private final ClassroomService classroom;
    private final CoursePort courses;private final IdentityPort identities;private final RosterFileReader reader;private final AuditLog audit;
    private final TransactionTemplate transaction;private final Clock clock;private final Semaphore confirmation=new Semaphore(1);
    public ImportService(ImportMapper imports,ClassroomMapper classes,ClassroomService classroom,CoursePort courses,IdentityPort identities,
                         RosterFileReader reader,AuditLog audit,PlatformTransactionManager manager,Clock clock) {
        this.imports=imports;this.classes=classes;this.classroom=classroom;this.courses=courses;this.identities=identities;this.reader=reader;this.audit=audit;
        this.transaction=new TransactionTemplate(manager);this.clock=clock;
    }
    private void writable(long course,long classId) {
        if(courses.requireTeacher(course,true).status().equals("ARCHIVED")) throw ApiException.conflict("归档课程不能导入");
        classroom.requireOwner(classId);classes.lock(classId);
        if(!classes.linked(course,classId)) throw ApiException.invalid("请先将班级关联到所选课程");
    }
    public Preview preview(long course,long classId,MultipartFile file) {
        CurrentUser.get().require("TEACHER");courses.requireTeacher(course,false);classroom.requireOwner(classId);
        var rows=reader.read(file);String hash;
        try { hash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(file.getBytes())); }
        catch(Exception e) { throw ApiException.invalid("文件读取失败"); }
        long id=Objects.requireNonNull(transaction.execute(status -> {
            writable(course,classId);long job=imports.create(CurrentUser.get().id(),course,classId,hash);
            for(var row:rows) {
                String error=row.error();var existing=identities.findStudent(row.studentNo());
                if(existing!=null && !existing.name().equals(row.displayName())) error=append(error,"已有学号姓名不符，不能覆盖身份");
                if(existing==null && identities.loginExists(row.studentNo())) error=append(error,"登录名已被非学生账号占用");
                imports.row(job,row.rowNo(),row.studentNo(),row.displayName(),error);
            }
            return job;
        }));
        return get(id);
    }
    private String append(String left,String right) { return left.isEmpty()?right:left+"；"+right; }
    private ImportMapper.Job owned(long id,boolean lock) {
        var actor=CurrentUser.get();actor.require("TEACHER");var job=lock?imports.lock(id):imports.get(id);
        if(job==null || job.actorId()!=actor.id()) throw ApiException.missing();
        courses.requireTeacher(job.courseId(),false);classroom.requireOwner(job.classId());return job;
    }
    public Preview get(long id) {
        var job=owned(id,false);var rows=imports.rows(id);
        boolean ready=job.status().equals("PREVIEW") && job.expiresAt().toInstant().isAfter(clock.instant()) && rows.stream().allMatch(r -> r.error().isEmpty());
        return new Preview(Long.toString(id),job.status(),Long.toString(job.courseId()),Long.toString(job.classId()),rows,ready);
    }
    public Result confirm(long id,String key) {
        if(key==null || !key.matches("[A-Za-z0-9_-]{8,100}")) throw ApiException.invalid("确认操作需要有效的Idempotency-Key");
        var job=owned(id,false);
        if(job.status().equals("CONFIRMED")) return replay(id);
        if(!confirmation.tryAcquire()) throw new ApiException(429,"IMPORT_BUSY","正在确认另一份名单，请稍后重试");
        try {
            var rows=imports.rows(id);
            if(!job.expiresAt().toInstant().isAfter(clock.instant())) throw ApiException.conflict("预检已过期，请重新上传");
            if(rows.isEmpty() || rows.stream().anyMatch(r -> !r.error().isEmpty())) throw ApiException.invalid("预检存在错误，请修正后重新上传");
            // BCrypt is performed before opening the write transaction; plaintext credentials are never stored or logged.
            Map<String,IdentityPort.PreparedStudent> prepared=new HashMap<>();
            for(var row:rows) if(!row.duplicate() && identities.findStudent(row.studentNo())==null) prepared.put(row.studentNo(),identities.prepareStudent(row.studentNo(),row.displayName()));
            return transaction.execute(status -> commit(id,key,prepared));
        } finally { confirmation.release(); }
    }
    private Result commit(long id,String key,Map<String,IdentityPort.PreparedStudent> prepared) {
        var job=owned(id,true);if(job.status().equals("CONFIRMED")) return replay(id);
        if(!job.expiresAt().toInstant().isAfter(clock.instant())) throw ApiException.conflict("预检已过期，请重新上传");
        writable(job.courseId(),job.classId());var rows=imports.rows(id);List<InitialCredential> credentials=new ArrayList<>();
        // rows() rechecks both active links under the course and class locks.
        for(var row:rows) {
            if (row.duplicate()) continue;
            var student=identities.findStudent(row.studentNo());boolean created=false;
            if(student==null) {
                var value=prepared.get(row.studentNo());if(value==null) throw ApiException.conflict("身份数据已变化，请重新预检");
                var result=identities.createStudent(value);student=result.student();created=true;
                credentials.add(new InitialCredential(student.studentNo(),student.name(),result.initialPassword()));
            } else if(!student.name().equals(row.displayName())) throw ApiException.conflict("已有学生身份发生变化，请重新预检");
            classes.add(job.classId(),student.id());classes.enroll(job.courseId(),student.id());imports.result(id,row.rowNo(),student.id(),created);
        }
        int skipped = (int) rows.stream().filter(ImportMapper.Row::duplicate).count();
        imports.confirm(id,key);audit.record(CurrentUser.get().id(),"ROSTER_CONFIRMED","IMPORT",Long.toString(id),"处理 " + (rows.size()-skipped) + "，排除重复 " + skipped);
        return new Result(Long.toString(id),rows.size(),credentials.size(),skipped,false,credentials);
    }
    private Result replay(long id) { var rows=imports.rows(id);return new Result(Long.toString(id),rows.size(),(int)rows.stream().filter(ImportMapper.Row::createdAccount).count(),(int)rows.stream().filter(ImportMapper.Row::duplicate).count(),true,List.of()); }
}
