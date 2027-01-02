package org.courseplatform.question.application;

import java.util.List;
import java.util.HashMap;
import java.util.Map;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.question.domain.QuestionInput;
import org.courseplatform.question.domain.QuestionState.Status;
import org.courseplatform.question.infrastructure.QuestionMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import tools.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class QuestionServiceTest {
    private final CoursePort courses = mock(CoursePort.class);
    private final QuestionMapper mapper = mock(QuestionMapper.class);
    private final AuditLog audit = mock(AuditLog.class);
    private final ObjectMapper json = new ObjectMapper();
    private final QuestionService service = new QuestionService(courses, mapper, audit, json);
    private final Map<String, Object> body = Map.of("courseId", "42", "difficulty", "HARD",
            "typeCode", "TRUE_FALSE", "stem", "<script>示例</script>", "answer", false);

    @BeforeEach void teacher() {
        var teacher = new CurrentUser.Principal() {
            public long id() { return 9; }
            public String role() { return "TEACHER"; }
        };
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(teacher, null, List.of()));
    }

    @AfterEach void clear() {
        SecurityContextHolder.clearContext();
    }

    private CourseView course(String status) {
        return new CourseView("42", "C", "T", "课程", "", "", status, 1, "教师");
    }

    @Test void invalidAndArchivedInputsNeverReachPersistence() {
        assertThrows(QuestionInput.Invalid.class, () -> service.create(Map.of("courseId", "42")));
        when(courses.requireTeacher(42, true)).thenReturn(course("ARCHIVED"));
        when(courses.requireTeacher(42, false)).thenReturn(course("ARCHIVED"));
        assertEquals(409, assertThrows(ApiException.class, () -> service.create(body)).status);
        assertEquals(409, assertThrows(ApiException.class, () ->
                service.rename(42, "MULTI_CHOICE", Map.of("displayName", "多项选择"))).status);
        verifyNoInteractions(mapper, audit);
    }

    @Test void unauthorizedCourseIsRejectedBeforeQuestionAccess() {
        when(courses.requireTeacher(42, false)).thenThrow(ApiException.missing());
        when(courses.requireTeacher(42, true)).thenThrow(ApiException.missing());
        assertThrows(ApiException.class, () -> service.catalog(42));
        assertThrows(ApiException.class, () -> service.list(42, null, null, null, "", 1, 20));
        assertThrows(ApiException.class, () -> service.detail(42, 1));
        assertThrows(ApiException.class, () -> service.create(body));
        verifyNoInteractions(mapper, audit);
    }

    @Test void listAndCountShareCourseAndFilters() {
        when(courses.requireTeacher(42, false)).thenReturn(course("OPEN"));
        var filter = new QuestionMapper.Filter(42, QuestionInput.Type.MULTI_CHOICE, QuestionInput.Difficulty.HARD,
                Status.AVAILABLE, "甲");
        when(mapper.count(filter)).thenReturn(21L);
        var page = service.list(42, "MULTI_CHOICE", "HARD", "AVAILABLE", " 甲 ", 2, 20);
        assertEquals(21, page.total());
        verify(mapper).list(filter, 20, 20);
        assertThrows(ApiException.class, () -> service.list(42, null, null, null, "", 0, 20));
    }

    @Test void previewUsesBothIdsAndMissingObjectReturns404() {
        when(courses.requireTeacher(42, false)).thenReturn(course("OPEN"));
        assertEquals(404, assertThrows(ApiException.class, () -> service.detail(42, 8)).status);
        verify(mapper).detail(42, 8);
    }

    @Test void firstVersionKeepsFalseAndAuditExcludesAnswer() {
        when(courses.requireTeacher(42, true)).thenReturn(course("OPEN"));
        when(courses.requireTeacher(42, false)).thenReturn(course("OPEN"));
        var input = QuestionInput.parse(body);
        when(mapper.create(input, 9)).thenReturn(17L);
        var result = service.create(body);
        assertEquals("17", result.id());
        assertEquals(1, result.version());
        assertEquals(Status.DRAFT, result.status());
        String content = json.writeValueAsString(input.content());
        assertFalse(content.contains("options"));
        verify(mapper).insertVersion(17, 1, input, content);
        verify(audit).record(9, "QUESTION_CREATED", "QUESTION", "17", "TRUE_FALSE");
        when(mapper.detail(42, 17)).thenReturn(new QuestionMapper.DetailRow(
                "17", QuestionInput.Type.TRUE_FALSE, "HARD", input.stem(), 1, Status.DRAFT, "", content));
        assertEquals(false, service.detail(42, 17).content().answer());
    }

    @Test void renameKeepsStableTypeAndCourse() {
        when(courses.requireTeacher(42, true)).thenReturn(course("DRAFT"));
        when(courses.requireTeacher(42, false)).thenReturn(course("DRAFT"));
        service.rename(42, "MULTI_CHOICE", Map.of("displayName", "多项选择"));
        verify(mapper).rename(42, QuestionInput.Type.MULTI_CHOICE, "多项选择");
        assertThrows(QuestionInput.Invalid.class, () -> service.rename(42, "NEW", Map.of("displayName", "未知")));
        verifyNoMoreInteractions(mapper);
    }

    @Test void editInsertsRevisionUnderCourseLockAndKeepsAvailability() {
        currentQuestion(Status.AVAILABLE);
        var revision = new HashMap<>(body);
        revision.put("expectedVersion", 3);
        revision.put("expectedStatus", "AVAILABLE");
        var result = service.revise(17, revision);

        assertEquals(4, result.version());
        assertEquals(Status.AVAILABLE, result.status());
        var order = inOrder(courses, mapper, audit);
        order.verify(courses).requireTeacher(42, true);
        order.verify(courses).requireTeacher(42, false);
        order.verify(mapper).detail(42, 17);
        var input = QuestionInput.parse(body);
        order.verify(mapper).insertVersion(17, 4, input, json.writeValueAsString(input.content()));
        order.verify(mapper).pointToVersion(42, 17, 4);
        order.verify(audit).record(9, "QUESTION_REVISED", "QUESTION", "17", "version=4");
        verifyNoMoreInteractions(mapper);
    }

    @Test void optimisticConflictAndInvalidTransitionsDoNotWrite() {
        currentQuestion(Status.DRAFT);
        assertEquals("QUESTION_STATE_CHANGED", assertThrows(ApiException.class, () ->
                service.changeStatus(17, statusChange(2, "DRAFT", "AVAILABLE"))).code);
        assertEquals("QUESTION_STATE_CHANGED", assertThrows(ApiException.class, () ->
                service.changeStatus(17, statusChange(3, "DISABLED", "AVAILABLE"))).code);
        assertEquals("CONFLICT", assertThrows(ApiException.class, () ->
                service.changeStatus(17, statusChange(3, "DRAFT", "DISABLED"))).code);
        assertThrows(QuestionInput.Invalid.class, () -> service.changeStatus(17, statusChange(3, "DRAFT", "DRAFT")));
        verify(mapper, times(3)).detail(42, 17);
        verifyNoMoreInteractions(mapper);
        verifyNoInteractions(audit);
    }

    @Test void enablingDoesNotCreateRevisionAndRepeatedMatchingStateDoesNotWrite() {
        currentQuestion(Status.DRAFT);
        var available = service.changeStatus(17, statusChange(3, "DRAFT", "AVAILABLE"));
        assertEquals(Status.AVAILABLE, available.status());
        assertEquals(3, available.version());
        verify(mapper).changeStatus(42, 17, Status.AVAILABLE);
        verify(audit).record(9, "QUESTION_STATUS_CHANGED", "QUESTION", "17", "AVAILABLE");

        currentQuestion(Status.AVAILABLE);
        assertEquals(available, service.changeStatus(17, statusChange(3, "AVAILABLE", "AVAILABLE")));
        verify(mapper, times(2)).detail(42, 17);
        verifyNoMoreInteractions(mapper, audit);
    }

    private void currentQuestion(Status status) {
        when(courses.requireTeacher(42, true)).thenReturn(course("OPEN"));
        when(courses.requireTeacher(42, false)).thenReturn(course("OPEN"));
        when(mapper.detail(42, 17)).thenReturn(new QuestionMapper.DetailRow(
                "17", QuestionInput.Type.TRUE_FALSE, "HARD", "旧题干", 3, status, "", "{\"answer\":false}"));
    }

    private static Map<String, Object> statusChange(int version, String status, String target) {
        return Map.of("courseId", "42", "expectedVersion", version, "expectedStatus", status, "status", target);
    }
}
