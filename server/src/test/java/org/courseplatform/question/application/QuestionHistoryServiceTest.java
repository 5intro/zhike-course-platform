package org.courseplatform.question.application;

import java.time.OffsetDateTime;
import java.util.List;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.question.domain.QuestionHistory.Revision;
import org.courseplatform.question.domain.QuestionInput.Type;
import org.courseplatform.question.infrastructure.QuestionHistoryMapper;
import org.courseplatform.question.infrastructure.QuestionHistoryMapper.DetailRow;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class QuestionHistoryServiceTest {
    private static final OffsetDateTime CREATED = OffsetDateTime.parse("2027-01-01T08:00:00Z");

    private final CoursePort courses = mock(CoursePort.class);
    private final QuestionHistoryMapper mapper = mock(QuestionHistoryMapper.class);
    private final ObjectMapper json = new ObjectMapper();
    private final QuestionHistoryService service = new QuestionHistoryService(courses, mapper, json);

    @Test void pagesStayInDescendingOrderUnderTheOriginalVersionBoundary() {
        when(mapper.currentVersion(42, 7)).thenReturn(5, 6, 6);
        when(mapper.count(42, 7, 5)).thenReturn(4L);
        when(mapper.list(42, 7, 5, 2, 0)).thenReturn(List.of(revision(4), revision(3)));
        when(mapper.list(42, 7, 5, 2, 2)).thenReturn(List.of(revision(2), revision(1)));

        var first = service.list(42, 7, 1, 2, null);
        var next = service.list(42, 7, 2, 2, first.beforeVersion());
        assertEquals(List.of(4, 3), first.items().stream().map(Revision::version).toList());
        assertEquals(List.of(2, 1), next.items().stream().map(Revision::version).toList());
        assertEquals(4, next.total());
        assertEquals(5, next.beforeVersion());
        assertTrue(service.list(42, 7, 3, 2, first.beforeVersion()).items().isEmpty());
        verify(mapper, times(3)).count(42, 7, 5);
    }

    @Test void pageBoundsAreValidatedAndFirstVersionHasEmptyHistory() {
        for (var invalid : List.of(new int[]{0, 20}, new int[]{10001, 20}, new int[]{1, 0}, new int[]{1, 101})) {
            assertEquals(400, assertThrows(ApiException.class, () -> service.list(42, 7, invalid[0], invalid[1], null)).status);
        }
        assertEquals(400, assertThrows(ApiException.class, () -> service.list(42, 7, 1, 20, 0)).status);
        verifyNoInteractions(mapper);
        when(mapper.currentVersion(42, 7)).thenReturn(1);
        var page = service.list(42, 7, 1, 100, Integer.MAX_VALUE);
        assertEquals(1, page.beforeVersion());
        assertEquals(0, page.total());
        assertTrue(page.items().isEmpty());
        verify(mapper).list(42, 7, 1, 100, 0);
    }

    @Test void courseDenialPrecedesHistoryReads() {
        when(courses.requireTeacher(42, false)).thenThrow(ApiException.missing());
        assertEquals(404, assertThrows(ApiException.class, () -> service.list(42, 7, 1, 20, null)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> service.detail(42, 7, 1)).status);
        verifyNoInteractions(mapper);
    }

    @Test void aQuestionFromAnotherCourseIsMissingEvenForAnAuthorizedTeacher() {
        when(courses.requireTeacher(43, false)).thenReturn(
                new CourseView("43", "C", "T", "另一门课", "", "", "OPEN", 1, "教师"));
        when(mapper.currentVersion(43, 7)).thenReturn(null);
        assertEquals(404, assertThrows(ApiException.class, () -> service.list(43, 7, 1, 20, null)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> service.detail(43, 7, 1)).status);
        verify(courses, times(2)).requireTeacher(43, false);
        verify(mapper).currentVersion(43, 7);
        verify(mapper).detail(43, 7, 1);
        verifyNoMoreInteractions(mapper);
    }

    @Test void archivedCourseReturnsTheStoredOldVersionWithoutSubstitutingCurrentContent() {
        when(courses.requireTeacher(42, false)).thenReturn(
                new CourseView("42", "C", "T", "课程", "", "", "ARCHIVED", 1, "教师"));
        when(mapper.detail(42, 7, 1)).thenReturn(new DetailRow(
                "7", Type.TRUE_FALSE, "EASY", "旧题干", 1, CREATED, "旧解析", "{\"answer\":false}"));

        var old = service.detail(42, 7, 1);
        assertEquals("旧题干", old.stem());
        assertEquals("旧解析", old.explanation());
        assertEquals("EASY", old.difficulty());
        assertEquals(CREATED, old.createdAt());
        assertEquals(false, old.content().answer());
        assertEquals(1, old.version());
        assertEquals(404, assertThrows(ApiException.class, () -> service.detail(42, 7, 2)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> service.detail(42, 7, Integer.MAX_VALUE)).status);
        assertEquals(400, assertThrows(ApiException.class, () -> service.detail(42, 7, -1)).status);
        assertEquals(old, service.detail(42, 7, 1));
    }

    @Test void listItemsContainOnlyRevisionMetadata() {
        when(mapper.currentVersion(42, 7)).thenReturn(2);
        when(mapper.list(42, 7, 2, 20, 0)).thenReturn(List.of(revision(1)));
        var item = json.valueToTree(service.list(42, 7, 1, 20, null)).get("items").get(0);
        assertEquals(3, item.size());
        assertEquals(1, item.get("version").asInt());
        assertEquals("EASY", item.get("difficulty").asString());
        assertEquals(CREATED, OffsetDateTime.parse(item.get("createdAt").asString()));
    }

    private static Revision revision(int version) {
        return new Revision(version, "EASY", CREATED);
    }
}
