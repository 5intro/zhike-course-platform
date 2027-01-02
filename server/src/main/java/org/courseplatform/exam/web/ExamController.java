package org.courseplatform.exam.web;

import static org.courseplatform.exam.domain.ExamModels.*;

import jakarta.validation.Valid;
import java.util.List;
import org.courseplatform.exam.api.ExamQuestionSource.Candidate;
import org.courseplatform.exam.application.ExamAttemptService;
import org.courseplatform.exam.application.ExamResultsService;
import org.courseplatform.exam.application.ExamService;
import org.courseplatform.platform.web.ApiResponse;
import org.courseplatform.platform.web.PageResult;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class ExamController {
    private final ExamService exams;
    private final ExamAttemptService attempts;
    private final ExamResultsService results;

    public ExamController(ExamService exams, ExamAttemptService attempts, ExamResultsService results) {
        this.exams = exams;
        this.attempts = attempts;
        this.results = results;
    }

    @GetMapping("/exams")
    ApiResponse<PageResult<Summary>> list(@RequestParam(required = false) Long courseId,
                                         @RequestParam(required = false) Status status,
                                         @RequestParam(defaultValue = "1") int page,
                                         @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(exams.list(courseId, status, page, pageSize));
    }

    @GetMapping("/exams/question-bank")
    ApiResponse<PageResult<Candidate>> catalog(@RequestParam long courseId,
                                               @RequestParam(defaultValue = "") String q,
                                               @RequestParam(defaultValue = "1") int page,
                                               @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(exams.catalog(courseId, q, page, pageSize));
    }

    @PostMapping("/exams")
    ApiResponse<Detail> create(@Valid @RequestBody DraftInput input,
                               @RequestHeader("Idempotency-Key") String key) {
        return ApiResponse.of(exams.create(input, key));
    }

    @GetMapping("/exams/{id}")
    ApiResponse<Detail> detail(@PathVariable long id) {
        return ApiResponse.of(exams.detail(id));
    }

    @PatchMapping("/exams/{id}")
    ApiResponse<Detail> update(@PathVariable long id, @Valid @RequestBody DraftInput input) {
        return ApiResponse.of(exams.update(id, input));
    }

    @GetMapping("/exams/{id}/preview")
    ApiResponse<List<PaperQuestion>> preview(@PathVariable long id) {
        return ApiResponse.of(exams.preview(id));
    }

    @PostMapping("/exams/{id}/publish")
    ApiResponse<Detail> publish(@PathVariable long id, @Valid @RequestBody VersionInput input,
                                @RequestHeader("Idempotency-Key") String key) {
        return ApiResponse.of(exams.publish(id, input.version(), key));
    }

    @PostMapping("/exams/{id}/attempts")
    ApiResponse<AttemptView> start(@PathVariable long id) {
        return ApiResponse.of(attempts.start(id));
    }

    @GetMapping("/exam-attempts/{id}")
    ApiResponse<AttemptView> ownAttempt(@PathVariable long id) {
        return ApiResponse.of(attempts.detail(id));
    }

    @PutMapping("/exam-attempts/{id}/answers/{questionId}")
    ApiResponse<SavedAnswer> answer(@PathVariable long id, @PathVariable long questionId,
                                    @Valid @RequestBody SaveInput input) {
        return ApiResponse.of(attempts.save(id, questionId, input));
    }

    @PostMapping("/exam-attempts/{id}/submit")
    ApiResponse<AttemptView> submit(@PathVariable long id) {
        return ApiResponse.of(attempts.submit(id));
    }

    @GetMapping("/exams/{id}/attempts")
    ApiResponse<PageResult<GradingSummary>> gradingList(@PathVariable long id,
                                                        @RequestParam(defaultValue = "1") int page,
                                                        @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(results.list(id, page, pageSize));
    }

    @GetMapping("/exams/{id}/attempts/{attemptId}")
    ApiResponse<GradingView> gradingDetails(@PathVariable long id, @PathVariable long attemptId) {
        return ApiResponse.of(results.detail(id, attemptId));
    }

    @PutMapping("/exams/{id}/attempts/{attemptId}/grades/{questionId}")
    ApiResponse<GradingView> grade(@PathVariable long id, @PathVariable long attemptId,
                                   @PathVariable long questionId, @Valid @RequestBody GradeInput input) {
        return ApiResponse.of(results.grade(id, attemptId, questionId, input));
    }

    @PostMapping("/exams/{id}/results/publish")
    ApiResponse<Detail> publishResults(@PathVariable long id, @RequestHeader("Idempotency-Key") String key) {
        return ApiResponse.of(results.publish(id, key));
    }

    @GetMapping("/exams/{id}/results/me")
    ApiResponse<Result> ownResult(@PathVariable long id) {
        return ApiResponse.of(results.ownResult(id));
    }

    @GetMapping("/exams/{id}/statistics")
    ApiResponse<Statistics> statistics(@PathVariable long id) {
        return ApiResponse.of(results.statistics(id));
    }
}
