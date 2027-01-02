package org.courseplatform.knowledge.application;

import org.courseplatform.course.api.CoursePort;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.knowledge.api.KnowledgePort;
import org.courseplatform.knowledge.application.KnowledgeGraph.Chapter;
import org.courseplatform.knowledge.application.KnowledgeGraph.Edge;
import org.courseplatform.knowledge.application.KnowledgeGraph.EdgeKind;
import org.courseplatform.knowledge.application.KnowledgeGraph.Node;
import org.courseplatform.knowledge.application.KnowledgeGraph.NodeStatus;
import org.courseplatform.knowledge.infrastructure.KnowledgeMapper;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@Transactional(isolation = Isolation.READ_COMMITTED)
public class KnowledgeService {
    public record ChapterDraft(String name, int sortOrder) {}
    public record NodeDraft(long chapterId, String name, String description, NodeStatus status) {}

    private final CoursePort courses;
    private final KnowledgePort scope;
    private final KnowledgeMapper mapper;
    private final AuditLog audit;

    public KnowledgeService(CoursePort courses, KnowledgePort scope, KnowledgeMapper mapper, AuditLog audit) {
        this.courses = courses;
        this.scope = scope;
        this.mapper = mapper;
        this.audit = audit;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public KnowledgeGraph graph(long courseId) {
        var actor = CurrentUser.get();
        var course = courses.visible(courseId);
        var viewer = new KnowledgeGraph.Viewer(Long.toString(actor.id()), actor.role());
        return new KnowledgeGraph(course.id(), course.status(), viewer,
                mapper.chapters(courseId), mapper.nodes(courseId), mapper.edges(courseId));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Node node(long courseId, long nodeId) {
        courses.visible(courseId);
        var node = mapper.node(courseId, nodeId);
        if (node == null) throw ApiException.missing();
        return node;
    }

    public Chapter createChapter(long courseId, ChapterDraft draft) {
        beginWrite(courseId);
        var chapter = mapper.insertChapter(courseId, draft.name().strip(), draft.sortOrder());
        record("CHAPTER_CREATED", "CHAPTER", chapter.id(), courseId);
        return chapter;
    }

    public Chapter updateChapter(long courseId, long id, ChapterDraft draft, int version) {
        beginWrite(courseId);
        if (!mapper.hasChapter(courseId, id)) throw ApiException.missing();
        var chapter = mapper.updateChapter(courseId, id, draft.name().strip(), draft.sortOrder(), version);
        if (chapter == null) throw ApiException.conflict("章节已被修改，请刷新后核对");
        record("CHAPTER_UPDATED", "CHAPTER", chapter.id(), courseId);
        return chapter;
    }

    public Node createNode(long courseId, NodeDraft draft) {
        beginWrite(courseId);
        requireChapter(courseId, draft.chapterId());
        var node = mapper.insertNode(courseId, draft.chapterId(), draft.name().strip(), draft.description().strip(), draft.status());
        record("KNOWLEDGE_NODE_CREATED", "KNOWLEDGE_NODE", node.id(), courseId);
        return node;
    }

    public Node updateNode(long courseId, long id, NodeDraft draft, int version) {
        beginWrite(courseId);
        if (mapper.node(courseId, id) == null) throw ApiException.missing();
        requireChapter(courseId, draft.chapterId());
        var node = mapper.updateNode(courseId, id, draft.chapterId(), draft.name().strip(), draft.description().strip(),
                draft.status(), version);
        if (node == null) throw ApiException.conflict("知识点已被修改，请刷新后核对");
        record("KNOWLEDGE_NODE_UPDATED", "KNOWLEDGE_NODE", node.id(), courseId);
        return node;
    }

    public Edge addEdge(long courseId, long source, long target, EdgeKind kind) {
        beginWrite(courseId);
        if (source == target) throw ApiException.invalid("知识点不能与自身建立关系");
        scope.requireActiveNodes(courseId, List.of(source, target));
        if (kind == EdgeKind.PREREQUISITE && mapper.reaches(courseId, target, source)) {
            throw ApiException.conflict("该先修关系会形成环路");
        }
        long from = kind == EdgeKind.RELATED ? Math.min(source, target) : source;
        long to = kind == EdgeKind.RELATED ? Math.max(source, target) : target;
        var edge = mapper.insertEdge(courseId, from, to, kind);
        if (edge == null) throw ApiException.conflict("该知识点关系已存在");
        record("KNOWLEDGE_EDGE_CREATED", "KNOWLEDGE_EDGE", edge.id(), courseId);
        return edge;
    }

    public void deleteEdge(long courseId, long edgeId) {
        beginWrite(courseId);
        if (mapper.deleteEdge(courseId, edgeId) != 1) throw ApiException.missing();
        record("KNOWLEDGE_EDGE_DELETED", "KNOWLEDGE_EDGE", Long.toString(edgeId), courseId);
    }

    private void beginWrite(long courseId) {
        courses.requireWritableTeacher(courseId);
        mapper.ensureRevision(courseId);
        mapper.advanceRevision(courseId);
    }

    private void requireChapter(long courseId, long chapterId) {
        if (!mapper.hasChapter(courseId, chapterId)) throw ApiException.invalid("请选择本课程内的章节");
    }

    private void record(String action, String type, String id, long courseId) {
        audit.record(CurrentUser.get().id(), action, type, id, "课程 " + courseId);
    }
}
