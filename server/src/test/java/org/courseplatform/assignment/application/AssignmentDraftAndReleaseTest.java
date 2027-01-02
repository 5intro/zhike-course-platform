package org.courseplatform.assignment.application;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.courseplatform.assignment.api.AssignmentKnowledge;
import org.courseplatform.assignment.api.AssignmentRoster;
import org.courseplatform.assignment.application.AssignmentModels.DraftInput;
import org.courseplatform.assignment.application.AssignmentModels.Version;
import org.courseplatform.assignment.infrastructure.AssignmentMapper;
import org.courseplatform.assignment.infrastructure.AssignmentMapper.Assignment;
import org.courseplatform.assignment.infrastructure.SubmissionMapper;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.knowledge.api.KnowledgePort;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AssignmentDraftAndReleaseTest {
    private static final OffsetDateTime NOW = OffsetDateTime.parse("2027-01-01T08:00:00Z");
    private final Clock clock = Clock.fixed(Instant.from(NOW), ZoneOffset.UTC);
    private final CoursePort courses = mock(CoursePort.class);
    private final AssignmentMapper data = mock(AssignmentMapper.class);
    private final AuditLog audit = mock(AuditLog.class);
    private final AssignmentAccess access = new AssignmentAccess(courses, data, mock(SubmissionMapper.class), clock);
    private final AssignmentQueries queries = new AssignmentQueries(courses, data, access, clock);
    private final AssignmentDrafts drafts = new AssignmentDrafts(courses, data, access, queries, audit, clock);

    @BeforeEach void teacher() {
        CurrentUser.Principal teacher = new CurrentUser.Principal() {
            public long id() { return 7; }
            public String role() { return "TEACHER"; }
        };
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(teacher, null, List.of()));
        courseState("OPEN");
    }

    @AfterEach void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test void savesTwoDraftVersionsWithoutReplacingTheFirst() {
        when(data.create(2)).thenReturn(11L);
        when(data.find(2, 11)).thenReturn(new Assignment(11, 1, null), new Assignment(11, 2, null));
        when(data.version(11, 1)).thenReturn(version(1, "草稿一"));
        when(data.version(11, 2)).thenReturn(version(2, "草稿二"));
        assertEquals(1, drafts.create(2, input(0, "草稿一", NOW.plusHours(2), "")).draft().versionNo());
        assertEquals(2, drafts.update(2, 11, input(1, "草稿二", NOW.plusHours(2), "调整要求")).draft().versionNo());
        var stale = assertThrows(ApiException.class,
            () -> drafts.update(2, 11, input(1, "旧表单", NOW.plusHours(2), "调整要求")));
        assertDraftReviewRequired(stale);
        var writes = inOrder(courses, data);
        writes.verify(courses).requireTeacher(2, true);
        writes.verify(data).create(2);
        writes.verify(data).insertVersion(eq(11L), argThat(v -> v.versionNo() == 1 && v.title().equals("草稿一")));
        writes.verify(data).setDraft(11, 1);
        writes.verify(courses).requireTeacher(2, true);
        writes.verify(data).insertVersion(eq(11L), argThat(v -> v.versionNo() == 2 && v.reason().equals("调整要求")));
        writes.verify(data).setDraft(11, 2);
        verify(data, never()).setPublished(anyLong(), anyInt());
    }

    @Test void rejectsWrongCourseAndInvalidTimeBeforeVersionWrite() {
        when(courses.requireTeacher(99, true)).thenThrow(ApiException.missing());
        assertEquals(404, assertThrows(ApiException.class, () -> drafts.create(99, input(0, "草稿", NOW, ""))).status);
        verifyNoInteractions(data);
        assertEquals(400, assertThrows(ApiException.class, () -> drafts.create(2, input(0, "草稿", NOW, ""))).status);
        verify(data, never()).insertVersion(anyLong(), any());
    }

    @Test void missingAnyReleaseDependencyFailsClosed() {
        when(data.find(2, 11)).thenReturn(new Assignment(11, 1, null));
        AssignmentRoster roster = mock(AssignmentRoster.class);
        AssignmentKnowledge knowledge = mock(AssignmentKnowledge.class);
        var missingKnowledge = release(Map.of("roster", roster));
        var missingRoster = release(Map.of("knowledge", knowledge));
        assertEquals("ASSIGNMENT_RELEASE_UNAVAILABLE", assertThrows(ApiException.class, () -> missingKnowledge.publish(2, 11, 1)).code);
        assertEquals("ASSIGNMENT_RELEASE_UNAVAILABLE", assertThrows(ApiException.class, () -> missingRoster.publish(2, 11, 1)).code);
        verifyNoInteractions(roster, knowledge);
        verify(data, never()).addRecipient(anyLong(), anyLong());
        verify(data, never()).setPublished(anyLong(), anyInt());
    }

    @Test void unpublishedCourseBlocksReleaseWhileTheDraftCanStillBeSaved() {
        courseState("DRAFT");
        when(data.find(2, 11)).thenReturn(new Assignment(11, 1, null));
        var error = assertThrows(ApiException.class, () -> release(Map.of()).publish(2, 11, 1));
        assertEquals(409, error.status);
        assertEquals("CONFLICT", error.code);
        assertEquals("仅开放课程可以发布作业", error.getMessage());
        verify(data, never()).setPublished(anyLong(), anyInt());

        when(data.version(11, 2)).thenReturn(version(2, "草稿修订"));
        assertTrue(drafts.update(2, 11, input(1, "草稿修订", NOW.plusHours(3), "调整要求")).canEdit());
        verify(data).setDraft(11, 2);
    }

    @Test void expiredFirstReleaseLeavesTheExistingDraftEditable() {
        when(data.find(2, 11)).thenReturn(new Assignment(11, 1, null));
        when(data.version(11, 1)).thenReturn(new Version(1, "草稿", "合成题面", NOW.minusHours(1), NOW, "", NOW, null));
        when(data.classes(11, 1)).thenReturn(List.of(101L));
        AssignmentRoster roster = (course, classes) -> List.of(21L);
        AssignmentKnowledge knowledge = (course, nodes) -> {};
        var error = assertThrows(ApiException.class, () -> release(Map.of("roster", roster, "knowledge", knowledge)).publish(2, 11, 1));
        assertEquals(409, error.status);
        assertEquals("CONFLICT", error.code);
        assertEquals("截止时间已过", error.getMessage());
        verify(data, never()).addRecipient(anyLong(), anyLong());
        verify(data, never()).setPublished(anyLong(), anyInt());

        when(data.version(11, 2)).thenReturn(version(2, "更新截止"));
        assertTrue(drafts.update(2, 11, input(1, "更新截止", NOW.plusHours(2), "调整截止")).canEdit());
        verify(data).setDraft(11, 2);
    }

    @Test void publishingAnOlderDraftRequiresReview() {
        when(data.find(2, 11)).thenReturn(new Assignment(11, 2, null));
        assertDraftReviewRequired(assertThrows(ApiException.class, () -> release(Map.of()).publish(2, 11, 1)));
        verify(data, never()).setPublished(anyLong(), anyInt());
    }

    @Test void anArchivedCourseRequiresReviewForBothDraftWrites() {
        courseState("ARCHIVED");
        assertDraftReviewRequired(assertThrows(ApiException.class, () -> release(Map.of()).publish(2, 11, 1)));
        assertDraftReviewRequired(assertThrows(ApiException.class,
            () -> drafts.update(2, 11, input(1, "草稿", NOW.plusHours(2), "调整要求"))));
        verifyNoInteractions(data);
    }

    @Test void anotherSessionCanPublishTheSameVersionAndFreezeItsTargets() {
        when(data.find(2, 11)).thenReturn(new Assignment(11, 1, 1));
        when(data.version(11, 1)).thenReturn(version(1, "原题面"));
        assertDraftReviewRequired(assertThrows(ApiException.class,
            () -> drafts.update(2, 11, input(1, "旧表单", NOW.plusHours(3), "调整截止"))));
        verify(data, never()).insertVersion(anyLong(), any());
    }

    @Test void ownerAdaptersValidateBeforeReleaseAndRosterIsDeduplicated() {
        when(data.find(2, 11)).thenReturn(new Assignment(11, 1, null));
        when(data.version(11, 1)).thenReturn(version(1, "草稿"));
        when(data.classes(11, 1)).thenReturn(List.of(101L, 102L));
        when(data.knowledge(11, 1)).thenReturn(List.of(55L));
        when(data.countRecipients(11)).thenReturn(2L);
        AssignmentRoster roster = mock(AssignmentRoster.class);
        when(roster.eligibleStudents(2, List.of(101L, 102L))).thenReturn(List.of(21L, 23L, 21L));
        KnowledgePort knowledge = mock(KnowledgePort.class);
        var result = release(Map.of("roster", roster, "knowledge", new AssignmentKnowledgeAdapter(knowledge))).publish(2, 11, 1);
        assertEquals(2, result.recipientCount());
        var order = inOrder(courses, knowledge, roster, data);
        order.verify(courses).requireTeacher(2, true);
        order.verify(knowledge).requireActiveNodes(2, List.of(55L));
        order.verify(roster).eligibleStudents(2, List.of(101L, 102L));
        order.verify(data).addRecipient(11, 21);
        order.verify(data).addRecipient(11, 23);
        order.verify(data).markPublished(11, 1, NOW);
        order.verify(data).setPublished(11, 1);
        verify(data, times(2)).addRecipient(eq(11L), anyLong());
    }

    @Test void adapterRejectionCannotPublishOrFreezeRecipients() {
        when(data.find(2, 11)).thenReturn(new Assignment(11, 1, null));
        when(data.version(11, 1)).thenReturn(version(1, "草稿"));
        when(data.classes(11, 1)).thenReturn(List.of(901L));
        AssignmentRoster roster = (course, classes) -> { throw ApiException.invalid("合成班级不关联课程"); };
        AssignmentKnowledge knowledge = (course, nodes) -> {};
        var release = release(Map.of("roster", roster, "knowledge", knowledge));
        assertEquals(400, assertThrows(ApiException.class, () -> release.publish(2, 11, 1)).status);
        verify(data, never()).addRecipient(anyLong(), anyLong());
        verify(data, never()).markPublished(anyLong(), anyInt(), any());
    }

    @Test void publishingRevisionRetainsExistingRoster() {
        when(data.find(2, 11)).thenReturn(new Assignment(11, 2, 1));
        when(data.version(11, 2)).thenReturn(version(2, "修订"));
        AssignmentRoster roster = mock(AssignmentRoster.class);
        AssignmentKnowledge knowledge = mock(AssignmentKnowledge.class);
        var result = release(Map.of("roster", roster, "knowledge", knowledge)).publish(2, 11, 2);
        assertEquals(2, result.publishedVersion());
        verifyNoInteractions(roster);
        verify(data, never()).addRecipient(anyLong(), anyLong());
        verify(data).setPublished(11, 2);
    }

    @Test void contributorReportsAnUnfinishedPublishedAssignment() {
        var contributor = new AssignmentArchiveBlocker(data, clock);
        when(data.blocksArchive(2, NOW)).thenReturn(true, false);
        assertEquals(List.of("作业提交窗口尚未结束"), contributor.blockers(2));
        verify(data, never()).lockPublishedForArchive(anyLong());
        assertTrue(contributor.blockers(2).isEmpty());
        verify(data).lockPublishedForArchive(2);
    }

    private void courseState(String status) {
        when(courses.requireTeacher(2, true)).thenReturn(new CourseView("2", "C2", "T", "合成课程", "", "", status, 0, ""));
    }

    private static void assertDraftReviewRequired(ApiException error) {
        assertEquals(409, error.status);
        assertEquals("ASSIGNMENT_DRAFT_REVIEW_REQUIRED", error.code);
    }

    private AssignmentRelease release(Map<String, Object> beans) {
        var providers = new StaticListableBeanFactory(beans);
        return new AssignmentRelease(courses, data, access, queries, providers.getBeanProvider(AssignmentRoster.class),
            providers.getBeanProvider(AssignmentKnowledge.class), audit, clock);
    }

    private static DraftInput input(int expected, String title, OffsetDateTime dueAt, String reason) {
        return new DraftInput(expected, title, "合成题面", NOW, dueAt, List.of("101"), List.of(), reason);
    }

    private static Version version(int versionNo, String title) {
        return new Version(versionNo, title, "合成题面", NOW, NOW.plusHours(2), "", NOW, null);
    }
}
