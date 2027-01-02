package org.courseplatform.experiment.web;

import jakarta.validation.Valid;
import org.courseplatform.experiment.api.ExperimentKnowledgePort.Point;
import org.courseplatform.experiment.application.ExperimentModels.*;
import org.courseplatform.experiment.application.ExperimentService;
import org.courseplatform.experiment.application.LabSubmissionService;
import org.courseplatform.platform.web.ApiResponse;
import org.courseplatform.platform.web.PageResult;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.net.URI;
import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class ExperimentController {
    private final ExperimentService experiments;
    private final LabSubmissionService submissions;

    public ExperimentController(ExperimentService experiments, LabSubmissionService submissions) {
        this.experiments = experiments;
        this.submissions = submissions;
    }

    @GetMapping("/experiments")
    ApiResponse<PageResult<Summary>> list(@RequestParam long courseId,
                                         @RequestParam(defaultValue = "1") int page,
                                         @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(experiments.list(courseId, page, pageSize));
    }

    @GetMapping("/experiments/{id}")
    ApiResponse<Detail> detail(@PathVariable long id) {
        return ApiResponse.of(experiments.detail(id));
    }

    @GetMapping("/experiments/knowledge-points")
    ApiResponse<List<Point>> knowledge(@RequestParam long courseId) {
        return ApiResponse.of(experiments.knowledgePoints(courseId));
    }

    @PostMapping("/experiments")
    ApiResponse<Detail> create(@Valid @RequestBody Edit form, @RequestHeader("Idempotency-Key") String key) {
        return ApiResponse.of(experiments.create(form, key));
    }

    @PutMapping("/experiments/{id}")
    ApiResponse<Detail> update(@PathVariable long id, @Valid @RequestBody Edit form) {
        return ApiResponse.of(experiments.update(id, form));
    }

    @PostMapping("/experiments/{id}/publish")
    ApiResponse<Detail> publish(@PathVariable long id, @Valid @RequestBody Publish form,
                                @RequestHeader("Idempotency-Key") String key) {
        return ApiResponse.of(experiments.publish(id, form, key));
    }

    @PostMapping("/experiments/{id}/runs")
    ResponseEntity<ApiResponse<Submission>> sample(@PathVariable long id, @Valid @RequestBody Send form,
                                                    @RequestHeader("Idempotency-Key") String key) {
        return accepted(submissions.submit(id, Kind.SAMPLE, form, key));
    }

    @PostMapping("/experiments/{id}/submissions")
    ResponseEntity<ApiResponse<Submission>> submit(@PathVariable long id, @Valid @RequestBody Send form,
                                                    @RequestHeader("Idempotency-Key") String key) {
        return accepted(submissions.submit(id, Kind.FORMAL, form, key));
    }

    @GetMapping("/experiments/{id}/submissions")
    ApiResponse<PageResult<Submission>> teacherHistory(@PathVariable long id, @RequestParam(required = false) Long studentId,
                                                        @RequestParam(defaultValue = "1") int page,
                                                        @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(submissions.teacherHistory(id, studentId, page, pageSize));
    }

    @GetMapping("/experiments/{id}/my-submissions")
    ApiResponse<PageResult<Submission>> myHistory(@PathVariable long id, @RequestParam(required = false) Kind kind,
                                                  @RequestParam(defaultValue = "1") int page,
                                                  @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(submissions.mine(id, kind, page, pageSize));
    }

    @GetMapping("/experiments/{id}/grades")
    ApiResponse<PageResult<Grade>> grades(@PathVariable long id, @RequestParam(defaultValue = "1") int page,
                                         @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(submissions.grades(id, page, pageSize));
    }

    @GetMapping("/lab-submissions/{id}")
    ApiResponse<Submission> submission(@PathVariable long id) {
        return ApiResponse.of(submissions.detail(id));
    }

    @GetMapping("/lab-submissions/{id}/version")
    ResponseEntity<ApiResponse<FrozenSubmissionVersion>> frozenVersion(@PathVariable long id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.of(submissions.frozenVersion(id)));
    }

    @PostMapping("/lab-submissions/{id}/rejudge")
    ResponseEntity<ApiResponse<Submission>> rejudge(@PathVariable long id, @Valid @RequestBody Rejudge form,
                                                     @RequestHeader("Idempotency-Key") String key) {
        return accepted(submissions.rejudge(id, form, key));
    }

    private static ResponseEntity<ApiResponse<Submission>> accepted(Submission submission) {
        return ResponseEntity.accepted()
                .location(URI.create("/api/v1/lab-submissions/" + submission.id())).body(ApiResponse.of(submission));
    }
}
