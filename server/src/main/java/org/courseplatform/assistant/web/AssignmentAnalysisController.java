package org.courseplatform.assistant.web;

import org.courseplatform.assistant.application.AssignmentAnalysis;
import org.courseplatform.platform.web.ApiResponse;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/courses/{courseId}/assignments/{id}/versions/{version}/ai-analysis")
public class AssignmentAnalysisController {
    private final AssignmentAnalysis analysis;

    public AssignmentAnalysisController(AssignmentAnalysis analysis) {
        this.analysis = analysis;
    }

    @GetMapping
    ApiResponse<AssignmentAnalysis.View> read(@PathVariable long courseId, @PathVariable long id, @PathVariable int version) {
        return ApiResponse.of(analysis.read(courseId, id, version));
    }

    @PostMapping
    ApiResponse<AssignmentAnalysis.View> generate(@PathVariable long courseId, @PathVariable long id, @PathVariable int version) {
        return ApiResponse.of(analysis.generate(courseId, id, version));
    }
}
