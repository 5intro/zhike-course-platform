package org.courseplatform.knowledge.application;

import java.util.List;

public record KnowledgeGraph(String courseId, String courseStatus, Viewer viewer, List<Chapter> chapters,
                             List<Node> nodes, List<Edge> edges) {
    public enum NodeStatus { ACTIVE, INACTIVE }
    public enum EdgeKind { PREREQUISITE, RELATED }

    public record Viewer(String id, String role) {}
    public record Chapter(String id, String name, int sortOrder, int version) {}

    public record Node(String id, String chapterId, String name, String description, NodeStatus status, int version) {}

    public record Edge(String id, String sourceId, String targetId, EdgeKind kind) {}
}
