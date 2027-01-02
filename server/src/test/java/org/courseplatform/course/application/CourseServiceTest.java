package org.courseplatform.course.application;

import org.courseplatform.course.api.CourseActivityPort;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.course.infrastructure.CourseMapper;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class CourseServiceTest {
    private record Actor(long id, String role) implements CurrentUser.Principal {}

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    private void login(String role) {
        var authentication = new UsernamePasswordAuthenticationToken(new Actor(1, role), null, List.of());
        SecurityContextHolder.getContext().setAuthentication(authentication);
    }

    private CourseView course(String status) {
        return new CourseView("2", "C1", "T1", "课程", "", "", status, 1, "教师");
    }

    private void teachingCourse(CourseMapper mapper, String status) {
        when(mapper.isTeacher(2, 1)).thenReturn(true);
        when(mapper.lock(2)).thenReturn(2L);
        when(mapper.byId(2)).thenReturn(course(status));
    }

    @Test
    void otherTeachersCannotLockOrReadPrivateCourse() {
        login("TEACHER");
        var mapper = mock(CourseMapper.class);
        when(mapper.byId(2)).thenReturn(course("DRAFT"));
        var service = new CourseService(mapper, id -> List.of(), mock(AuditLog.class), List.of());

        assertEquals(404, assertThrows(ApiException.class, () -> service.requireWritableTeacher(2)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> service.visible(2)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> service.requireOpenForPublication(2)).status);
        verify(mapper, never()).lock(anyLong());
    }

    @Test
    void onlyEnrolledStudentsSeeOpenAndArchivedCourses() {
        login("STUDENT");
        var mapper = mock(CourseMapper.class);
        var service = new CourseService(mapper, id -> List.of(), mock(AuditLog.class), List.of());
        when(mapper.byId(2)).thenReturn(course("DRAFT"), course("OPEN"), course("ARCHIVED"), course("OPEN"));
        when(mapper.isStudent(2, 1)).thenReturn(true, true, false);

        assertEquals(404, assertThrows(ApiException.class, () -> service.visible(2)).status);
        assertEquals("OPEN", service.visible(2).status());
        assertEquals("ARCHIVED", service.visible(2).status());
        assertEquals(404, assertThrows(ApiException.class, () -> service.visible(2)).status);
        assertEquals(403, assertThrows(ApiException.class, () -> service.requireWritableTeacher(2)).status);
        assertEquals(403, assertThrows(ApiException.class, () -> service.requireOpenForPublication(2)).status);
        verify(mapper, never()).lock(anyLong());
    }

    @Test
    void archivedCourseRemainsReadableButRejectsWritesAfterTakingLock() {
        login("TEACHER");
        var mapper = mock(CourseMapper.class);
        teachingCourse(mapper, "ARCHIVED");
        var service = new CourseService(mapper, id -> List.of(), mock(AuditLog.class), List.of());

        assertEquals("ARCHIVED", service.visible(2).status());
        assertEquals(409, assertThrows(ApiException.class, () -> service.requireWritableTeacher(2)).status);
        var order = inOrder(mapper);
        order.verify(mapper).lock(2);
        order.verify(mapper).byId(2);
        verify(mapper, never()).status(anyLong(), anyString());
    }

    @Test
    void teachingPermissionIsRecheckedAfterWaitingForTheCourseLock() {
        login("TEACHER");
        var mapper = mock(CourseMapper.class);
        when(mapper.isTeacher(2, 1)).thenReturn(true, false);
        when(mapper.lock(2)).thenReturn(2L);
        var service = new CourseService(mapper, id -> List.of(), mock(AuditLog.class), List.of());

        assertEquals(404, assertThrows(ApiException.class, () -> service.requireWritableTeacher(2)).status);
        var order = inOrder(mapper);
        order.verify(mapper).isTeacher(2, 1);
        order.verify(mapper).lock(2);
        order.verify(mapper).isTeacher(2, 1);
        verify(mapper, never()).byId(anyLong());
    }

    @Test
    void publicationReturnsOpenCourseReadAfterLockAndTeachingRecheck() {
        login("TEACHER");
        var mapper = mock(CourseMapper.class);
        teachingCourse(mapper, "OPEN");
        CoursePort port = new CourseService(mapper, id -> List.of(), mock(AuditLog.class), List.of());

        assertEquals(course("OPEN"), port.requireOpenForPublication(2));
        var order = inOrder(mapper);
        order.verify(mapper).isTeacher(2, 1);
        order.verify(mapper).lock(2);
        order.verify(mapper).isTeacher(2, 1);
        order.verify(mapper).byId(2);
        verifyNoMoreInteractions(mapper);
    }

    @ParameterizedTest
    @ValueSource(strings = {"DRAFT", "ARCHIVED"})
    void publicationRejectsNonOpenCourseReadAfterLock(String status) {
        login("TEACHER");
        var mapper = mock(CourseMapper.class);
        teachingCourse(mapper, status);
        var service = new CourseService(mapper, id -> List.of(), mock(AuditLog.class), List.of());

        assertEquals(409, assertThrows(ApiException.class, () -> service.requireOpenForPublication(2)).status);
        var order = inOrder(mapper);
        order.verify(mapper).lock(2);
        order.verify(mapper).byId(2);
        verify(mapper, times(1)).byId(2);
    }

    @Test
    void publicationHidesCourseWhenTeachingAccessIsLostWhileWaitingForLock() {
        login("TEACHER");
        var mapper = mock(CourseMapper.class);
        when(mapper.isTeacher(2, 1)).thenReturn(true, false);
        when(mapper.lock(2)).thenReturn(2L);
        var service = new CourseService(mapper, id -> List.of(), mock(AuditLog.class), List.of());

        assertEquals(404, assertThrows(ApiException.class, () -> service.requireOpenForPublication(2)).status);
        var order = inOrder(mapper);
        order.verify(mapper).isTeacher(2, 1);
        order.verify(mapper).lock(2);
        order.verify(mapper).isTeacher(2, 1);
        verify(mapper, never()).byId(anyLong());
    }

    @Test
    void blockersPreventArchiveWriteAfterTakingCourseLock() {
        login("TEACHER");
        var mapper = mock(CourseMapper.class);
        var activity = mock(CourseActivityPort.class);
        teachingCourse(mapper, "OPEN");
        when(activity.blockers(2)).thenReturn(List.of("考试待阅卷"));
        var service = new CourseService(mapper, activity, mock(AuditLog.class), List.of());

        assertEquals(409, assertThrows(ApiException.class, () -> service.archive(2)).status);
        var order = inOrder(mapper, activity);
        order.verify(mapper).lock(2);
        order.verify(mapper).byId(2);
        order.verify(activity).blockers(2);
        verify(mapper, never()).status(anyLong(), anyString());
    }

    @Test
    void graphRecordsBlockDraftDeletionBeforeRemovingTeachers() {
        login("TEACHER");
        var mapper = mock(CourseMapper.class);
        teachingCourse(mapper, "DRAFT");
        var service = new CourseService(mapper, id -> List.of(), mock(AuditLog.class), List.of(id -> id == 2));

        assertEquals(409, assertThrows(ApiException.class, () -> service.delete(2)).status);
        verify(mapper, never()).removeTeachers(anyLong());
        verify(mapper, never()).delete(anyLong());
    }

    @Test
    void emptyDraftDeletionStillRemovesOnlyItsTeacherLinksAndCourse() {
        login("TEACHER");
        var mapper = mock(CourseMapper.class);
        teachingCourse(mapper, "DRAFT");
        var service = new CourseService(mapper, id -> List.of(), mock(AuditLog.class), List.of(id -> false));

        service.delete(2);
        var order = inOrder(mapper);
        order.verify(mapper).lock(2);
        order.verify(mapper).removeTeachers(2);
        order.verify(mapper).delete(2);
    }

    @Test
    void staleCourseVersionIsRejectedWithoutRecordingChange() {
        login("TEACHER");
        var mapper = mock(CourseMapper.class);
        var audit = mock(AuditLog.class);
        teachingCourse(mapper, "OPEN");
        var service = new CourseService(mapper, id -> List.of(), audit, List.of());

        assertEquals(409, assertThrows(ApiException.class, () -> service.update(2, "C1", "T1", "新名称", "", "", 0)).status);
        verify(mapper).update(2, "C1", "T1", "新名称", "", "", 0);
        verifyNoInteractions(audit);
    }

    @Test
    void htmlSanitizationRemovesExecutableContentButKeepsEmphasis() {
        String clean = CourseService.clean(
                "<p><strong>重点</strong><script>alert(1)</script><img src=x onerror=alert(1)><a href='javascript:alert(1)'>链接</a></p>");
        assertTrue(clean.contains("<strong>重点</strong>"));
        assertFalse(clean.contains("<script"));
        assertFalse(clean.contains("onerror"));
        assertFalse(clean.contains("javascript:"));
    }
}
