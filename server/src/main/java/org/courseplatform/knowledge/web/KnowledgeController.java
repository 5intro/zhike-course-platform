package org.courseplatform.knowledge.web;

import jakarta.validation.Valid;
import org.courseplatform.knowledge.application.KnowledgeGraph;
import org.courseplatform.knowledge.application.KnowledgeGraph.Chapter;
import org.courseplatform.knowledge.application.KnowledgeGraph.Edge;
import org.courseplatform.knowledge.application.KnowledgeGraph.Node;
import org.courseplatform.knowledge.application.KnowledgeService;
import org.courseplatform.platform.web.ApiResponse;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

import static org.courseplatform.knowledge.web.KnowledgeInputs.id;
import static org.courseplatform.knowledge.web.KnowledgeInputs.version;

@RestController
@RequestMapping("/api/v1")
public class KnowledgeController {
    private final KnowledgeService service;

    public KnowledgeController(KnowledgeService service) {
        this.service = service;
    }

    @GetMapping("/courses/{id}/knowledge-graph")
    ApiResponse<KnowledgeGraph> graph(@PathVariable("id") String courseId) {
        return ApiResponse.of(service.graph(id(courseId)));
    }

    @GetMapping("/courses/{id}/knowledge-nodes/{nodeId}")
    ApiResponse<Node> node(@PathVariable("id") String courseId, @PathVariable String nodeId) {
        return ApiResponse.of(service.node(id(courseId), id(nodeId)));
    }

    @PostMapping("/knowledge-chapters")
    ApiResponse<Chapter> createChapter(@RequestBody @Valid KnowledgeInputs.Chapter input) {
        return ApiResponse.of(service.createChapter(id(input.courseId()), input.draft()));
    }

    @PatchMapping("/knowledge-chapters/{chapterId}")
    ApiResponse<Chapter> updateChapter(@PathVariable String chapterId, @RequestBody @Valid KnowledgeInputs.Chapter input) {
        return ApiResponse.of(service.updateChapter(id(input.courseId()), id(chapterId), input.draft(), version(input.version())));
    }

    @PostMapping("/knowledge-nodes")
    ApiResponse<Node> createNode(@RequestBody @Valid KnowledgeInputs.Node input) {
        return ApiResponse.of(service.createNode(id(input.courseId()), input.draft()));
    }

    @PatchMapping("/knowledge-nodes/{nodeId}")
    ApiResponse<Node> updateNode(@PathVariable String nodeId, @RequestBody @Valid KnowledgeInputs.Node input) {
        return ApiResponse.of(service.updateNode(id(input.courseId()), id(nodeId), input.draft(), version(input.version())));
    }

    @PostMapping("/knowledge-edges")
    ApiResponse<Edge> createEdge(@RequestBody @Valid KnowledgeInputs.Edge input) {
        return ApiResponse.of(service.addEdge(id(input.courseId()), id(input.sourceId()), id(input.targetId()), input.edgeKind()));
    }

    @DeleteMapping("/knowledge-edges/{edgeId}")
    ApiResponse<Map<String, Boolean>> deleteEdge(@PathVariable String edgeId, @RequestParam String courseId) {
        service.deleteEdge(id(courseId), id(edgeId));
        return ApiResponse.of(Map.of("deleted", true));
    }
}
