package org.courseplatform.course.application;

import org.courseplatform.course.api.*;
import org.courseplatform.course.infrastructure.CourseMapper;
import org.courseplatform.identity.infrastructure.SessionUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class CourseServiceTest {
    @AfterEach void clear() { SecurityContextHolder.clearContext(); }
    void teacher() {
        var user=new SessionUser(1,"teacher","hash","TEACHER","ACTIVE",1);
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user,null,user.getAuthorities()));
    }
    @Test void otherTeachersCannotLockOrReadPrivateCourse() {
        teacher();var mapper=mock(CourseMapper.class);var service=new CourseService(mapper,id->List.of(),mock(AuditLog.class));
        var error=assertThrows(ApiException.class,()->service.requireTeacher(9,true));assertEquals(404,error.status);verify(mapper,never()).lock(anyLong());
    }
    @Test void blockersPreventArchiveWrite() {
        teacher();var mapper=mock(CourseMapper.class);when(mapper.isTeacher(2,1)).thenReturn(true);when(mapper.lock(2)).thenReturn(2L);
        when(mapper.byId(2)).thenReturn(new CourseView("2","C1","T1","课程","","","OPEN",1,"教师"));
        var service=new CourseService(mapper,id->List.of("考试待阅卷"),mock(AuditLog.class));
        assertEquals(409,assertThrows(ApiException.class,()->service.archive(2)).status);verify(mapper,never()).status(anyLong(),anyString());
    }
    @Test void htmlSanitizationRemovesExecutableContentButKeepsEmphasis() {
        String clean=CourseService.clean("<p><strong>重点</strong><script>alert(1)</script><img src=x onerror=alert(1)><a href='javascript:alert(1)'>链接</a></p>");
        assertTrue(clean.contains("<strong>重点</strong>"));assertFalse(clean.contains("<script"));assertFalse(clean.contains("onerror"));assertFalse(clean.contains("javascript:"));
    }
}
