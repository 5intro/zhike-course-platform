package org.courseplatform.knowledge.application;

import org.courseplatform.course.api.CoursePort;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.knowledge.application.KnowledgeGraph.Chapter;
import org.courseplatform.knowledge.application.KnowledgeGraph.Edge;
import org.courseplatform.knowledge.application.KnowledgeGraph.EdgeKind;
import org.courseplatform.knowledge.application.KnowledgeGraph.Node;
import org.courseplatform.knowledge.application.KnowledgeGraph.NodeStatus;
import org.courseplatform.knowledge.application.KnowledgeService.ChapterDraft;
import org.courseplatform.knowledge.application.KnowledgeService.NodeDraft;
import org.courseplatform.knowledge.infrastructure.KnowledgeMapper;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class KnowledgeServiceTest {
    private record Actor(long id, String role) implements CurrentUser.Principal {}

    private final CoursePort courses = mock(CoursePort.class);
    private final KnowledgeMapper mapper = mock(KnowledgeMapper.class);
    private final AuditLog audit = mock(AuditLog.class);
    private final KnowledgeScope scope = new KnowledgeScope(mapper);
    private final KnowledgeService service = new KnowledgeService(courses, scope, mapper, audit);

    @BeforeEach
    void login() {
        var authentication = new UsernamePasswordAuthenticationToken(new Actor(8, "TEACHER"), null, List.of());
        SecurityContextHolder.getContext().setAuthentication(authentication);
    }

    @AfterEach
    void logout() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void graphChecksVisibilityAndReadsOnlyTheRequestedCourse() {
        when(courses.visible(7)).thenReturn(new CourseView("7", "C7", "T1", "课程", "", "", "ARCHIVED", 1, "教师"));
        var chapter = new Chapter("5", "章节", 0, 0);
        when(mapper.chapters(7)).thenReturn(List.of(chapter));
        when(courses.visible(9)).thenThrow(ApiException.missing());

        var graph = service.graph(7);
        assertEquals("ARCHIVED", graph.courseStatus());
        assertEquals(new KnowledgeGraph.Viewer("8", "TEACHER"), graph.viewer());
        assertEquals(List.of(chapter), graph.chapters());
        assertEquals(404, assertThrows(ApiException.class, () -> service.graph(9)).status);
        var order = inOrder(courses, mapper);
        order.verify(courses).visible(7);
        order.verify(mapper).chapters(7);
        order.verify(mapper).nodes(7);
        order.verify(mapper).edges(7);
        verifyNoMoreInteractions(mapper);
    }

    @Test
    void graphIdentifiesTheAuthenticatedStudentWithoutNumericIdConversion() {
        var student = new Actor(9007199254740993L, "STUDENT");
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(student, null, List.of()));
        when(courses.visible(7)).thenReturn(new CourseView("7", "C7", "T1", "课程", "", "", "OPEN", 1, "教师"));

        assertEquals(new KnowledgeGraph.Viewer("9007199254740993", "STUDENT"), service.graph(7).viewer());
    }

    @Test
    void archiveAndNonOwnerFailuresPrecedeGraphWrites() {
        when(courses.requireWritableTeacher(7)).thenThrow(ApiException.conflict("归档课程只读"));
        when(courses.requireWritableTeacher(9)).thenThrow(ApiException.missing());
        assertEquals(409, assertThrows(ApiException.class, () -> service.createChapter(7, new ChapterDraft("章节", 0))).status);
        assertEquals(404, assertThrows(ApiException.class, () -> service.deleteEdge(9, 1)).status);
        verifyNoInteractions(mapper, audit);
    }

    @Test
    void chapterCreationHoldsCourseAndRevisionLocksBeforeWriting() {
        when(mapper.insertChapter(7, "章节", 10)).thenReturn(new Chapter("5", "章节", 10, 0));
        assertEquals("5", service.createChapter(7, new ChapterDraft(" 章节 ", 10)).id());

        var order = inOrder(courses, mapper, audit);
        order.verify(courses).requireWritableTeacher(7);
        order.verify(mapper).ensureRevision(7);
        order.verify(mapper).advanceRevision(7);
        order.verify(mapper).insertChapter(7, "章节", 10);
        order.verify(audit).record(8, "CHAPTER_CREATED", "CHAPTER", "5", "课程 7");
    }

    @Test
    void independentChapterAndNodeVersionsRejectStaleWrites() {
        when(mapper.hasChapter(7, 5)).thenReturn(true);
        when(mapper.node(7, 11)).thenReturn(new Node("11", "5", "原名称", "", NodeStatus.ACTIVE, 4));
        var draft = new NodeDraft(5, "新名称", "描述", NodeStatus.ACTIVE);

        assertEquals(409, assertThrows(ApiException.class, () -> service.updateChapter(7, 5, new ChapterDraft("新章节", 1), 2)).status);
        assertEquals(409, assertThrows(ApiException.class, () -> service.updateNode(7, 11, draft, 3)).status);
        verify(mapper).updateChapter(7, 5, "新章节", 1, 2);
        verify(mapper).updateNode(7, 11, 5, "新名称", "描述", NodeStatus.ACTIVE, 3);
        verifyNoInteractions(audit);
    }

    @Test
    void foreignChapterNodeAndEdgeAreRejectedInTargetCourse() {
        var draft = new NodeDraft(15, "知识点", "", NodeStatus.ACTIVE);
        assertEquals(400, assertThrows(ApiException.class, () -> service.createNode(7, draft)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> service.node(7, 11)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> service.updateNode(7, 11, draft, 1)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> service.deleteEdge(7, 21)).status);
        verify(mapper, never()).insertNode(anyLong(), anyLong(), anyString(), anyString(), any());
        verify(mapper, never()).updateNode(anyLong(), anyLong(), anyLong(), anyString(), anyString(), any(), anyInt());
        verify(mapper).deleteEdge(7, 21);
        verifyNoInteractions(audit);
    }

    @Test
    void successfulNodeCreateAndStatusUpdateKeepCourseScope() {
        var active = new Node("11", "5", "知识点", "描述", NodeStatus.ACTIVE, 0);
        var inactive = new Node("11", "5", "知识点", "描述", NodeStatus.INACTIVE, 1);
        when(mapper.hasChapter(7, 5)).thenReturn(true);
        when(mapper.node(7, 11)).thenReturn(active);
        when(mapper.insertNode(7, 5, "知识点", "描述", NodeStatus.ACTIVE)).thenReturn(active);
        when(mapper.updateNode(7, 11, 5, "知识点", "描述", NodeStatus.INACTIVE, 0)).thenReturn(inactive);

        assertEquals(active, service.createNode(7, new NodeDraft(5, "知识点", "描述", NodeStatus.ACTIVE)));
        assertEquals(inactive, service.updateNode(7, 11, new NodeDraft(5, "知识点", "描述", NodeStatus.INACTIVE), 0));
        verify(mapper, never()).deleteEdge(anyLong(), anyLong());
        verify(audit).record(8, "KNOWLEDGE_NODE_UPDATED", "KNOWLEDGE_NODE", "11", "课程 7");
    }

    @Test
    void nodeBindingChecksAllDistinctIdsInTheRequestedCourse() {
        when(mapper.countActiveNodes(7, Set.of(11L, 12L))).thenReturn(2);
        assertDoesNotThrow(() -> scope.requireActiveNodes(7, List.of(11L, 11L, 12L)));
        assertDoesNotThrow(() -> scope.requireActiveNodes(7, List.of()));
        assertEquals(400, assertThrows(ApiException.class, () -> scope.requireActiveNodes(7, null)).status);
        when(mapper.countActiveNodes(7, Set.of(11L, 99L))).thenReturn(1);
        assertEquals(400, assertThrows(ApiException.class, () -> scope.requireActiveNodes(7, List.of(11L, 99L))).status);
        assertEquals(400, assertThrows(ApiException.class, () -> scope.requireActiveNodes(7, List.of(0L))).status);
        verify(mapper, never()).countActiveNodes(7, Set.of());
    }

    @Test
    void prerequisiteRechecksReverseReachabilityUnderRevisionLock() {
        when(mapper.countActiveNodes(7, Set.of(11L, 13L))).thenReturn(2);
        when(mapper.reaches(7, 11, 13)).thenReturn(true);

        assertEquals(409, assertThrows(ApiException.class, () -> service.addEdge(7, 13, 11, EdgeKind.PREREQUISITE)).status);
        var order = inOrder(courses, mapper);
        order.verify(courses).requireWritableTeacher(7);
        order.verify(mapper).advanceRevision(7);
        order.verify(mapper).reaches(7, 11, 13);
        verify(mapper, never()).insertEdge(anyLong(), anyLong(), anyLong(), any());
        verifyNoInteractions(audit);
    }

    @Test
    void prerequisiteRejectsSelfLinkForeignEndpointAndDuplicate() {
        assertEquals(400, assertThrows(ApiException.class, () -> service.addEdge(7, 11, 11, EdgeKind.PREREQUISITE)).status);
        assertEquals(400, assertThrows(ApiException.class, () -> service.addEdge(7, 11, 91, EdgeKind.PREREQUISITE)).status);
        when(mapper.countActiveNodes(7, Set.of(11L, 12L))).thenReturn(2);
        var edge = new Edge("25", "11", "12", EdgeKind.PREREQUISITE);
        when(mapper.insertEdge(7, 11, 12, EdgeKind.PREREQUISITE)).thenReturn(edge, (Edge) null);

        assertEquals(edge, service.addEdge(7, 11, 12, EdgeKind.PREREQUISITE));
        assertEquals(409, assertThrows(ApiException.class, () -> service.addEdge(7, 11, 12, EdgeKind.PREREQUISITE)).status);
        verify(mapper, times(2)).insertEdge(7, 11, 12, EdgeKind.PREREQUISITE);
        verify(audit).record(8, "KNOWLEDGE_EDGE_CREATED", "KNOWLEDGE_EDGE", "25", "课程 7");
    }

    @Test
    void relatedEdgeUsesCanonicalEndpointsAndSkipsPrerequisiteCheck() {
        when(mapper.countActiveNodes(7, Set.of(11L, 12L))).thenReturn(2);
        var edge = new Edge("25", "11", "12", EdgeKind.RELATED);
        when(mapper.insertEdge(7, 11, 12, EdgeKind.RELATED)).thenReturn(edge, (Edge) null);

        assertEquals(edge, service.addEdge(7, 12, 11, EdgeKind.RELATED));
        assertEquals(409, assertThrows(ApiException.class, () -> service.addEdge(7, 11, 12, EdgeKind.RELATED)).status);
        verify(mapper, times(2)).insertEdge(7, 11, 12, EdgeKind.RELATED);
        verify(mapper, never()).reaches(anyLong(), anyLong(), anyLong());
    }
}
