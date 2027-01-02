package org.courseplatform.assignment.web;

import jakarta.validation.Valid;
import org.courseplatform.assignment.application.AssignmentAccess;
import org.courseplatform.assignment.application.AssignmentDrafts;
import org.courseplatform.assignment.application.AssignmentQueries;
import org.courseplatform.assignment.application.AssignmentRelease;
import org.courseplatform.assignment.application.AssignmentSubmissions;
import org.courseplatform.assignment.application.AssignmentModels.*;
import org.courseplatform.platform.web.ApiResponse;
import org.courseplatform.platform.web.PageResult;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/courses/{courseId}/assignments")
public class AssignmentController {
    private final AssignmentQueries queries;
    private final AssignmentDrafts drafts;
    private final AssignmentRelease release;
    private final AssignmentAccess access;
    private final AssignmentSubmissions submissions;

    public AssignmentController(AssignmentQueries queries, AssignmentDrafts drafts, AssignmentRelease release,
                                AssignmentAccess access, AssignmentSubmissions submissions) {
        this.queries = queries;
        this.drafts = drafts;
        this.release = release;
        this.access = access;
        this.submissions = submissions;
    }

    @GetMapping
    ApiResponse<PageResult<Summary>> list(@PathVariable long courseId, @RequestParam(defaultValue = "1") int page,
                                          @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(queries.list(courseId, page, pageSize));
    }

    @PostMapping
    ApiResponse<DraftView> create(@PathVariable long courseId, @Valid @RequestBody DraftInput input) {
        return ApiResponse.of(drafts.create(courseId, input));
    }

    @GetMapping("/{id}/draft")
    ApiResponse<DraftView> draft(@PathVariable long courseId, @PathVariable long id) {
        return ApiResponse.of(queries.draft(courseId, id));
    }

    @PutMapping("/{id}/draft")
    ApiResponse<DraftView> update(@PathVariable long courseId, @PathVariable long id, @Valid @RequestBody DraftInput input) {
        return ApiResponse.of(drafts.update(courseId, id, input));
    }

    @GetMapping("/{id}/versions")
    ApiResponse<PageResult<Version>> versions(@PathVariable long courseId, @PathVariable long id, @RequestParam(defaultValue = "1") int page,
                                             @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(queries.versions(courseId, id, page, pageSize));
    }

    @PostMapping("/{id}/publish")
    ApiResponse<DraftView> publish(@PathVariable long courseId, @PathVariable long id, @Valid @RequestBody PublishInput input) {
        return ApiResponse.of(release.publish(courseId, id, input.expectedVersion()));
    }

    @GetMapping("/{id}")
    ApiResponse<LearnerView> learner(@PathVariable long courseId, @PathVariable long id) {
        return ApiResponse.of(access.learner(courseId, id));
    }

    @PostMapping("/{id}/submissions")
    ApiResponse<Submission> submit(@PathVariable long courseId, @PathVariable long id, @Valid @RequestBody SubmitInput input) {
        return ApiResponse.of(submissions.submit(courseId, id, input));
    }

    @GetMapping("/{id}/submissions")
    ApiResponse<PageResult<Submission>> history(@PathVariable long courseId, @PathVariable long id, @RequestParam(defaultValue = "1") int page,
                                               @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(submissions.history(courseId, id, page, pageSize));
    }
}
