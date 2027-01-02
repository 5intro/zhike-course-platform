package org.courseplatform.question.web;

import java.util.Map;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.ApiResponse;
import org.courseplatform.platform.web.Errors.ErrorBody;
import org.courseplatform.platform.web.PageResult;
import org.courseplatform.question.application.QuestionHistoryService;
import org.courseplatform.question.application.QuestionService;
import org.courseplatform.question.application.QuestionService.Catalog;
import org.courseplatform.question.domain.QuestionHistory;
import org.courseplatform.question.domain.QuestionView.Detail;
import org.courseplatform.question.domain.QuestionInput;
import org.courseplatform.question.domain.QuestionView.Summary;
import org.courseplatform.question.domain.QuestionView.TypeName;
import org.slf4j.MDC;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class QuestionController {
    private final QuestionService service;
    private final QuestionHistoryService history;

    public QuestionController(QuestionService service, QuestionHistoryService history) {
        this.service = service;
        this.history = history;
    }

    @ModelAttribute
    void checkRole() {
        if (!"TEACHER".equals(CurrentUser.get().role())) throw ApiException.missing();
    }

    @GetMapping("/courses/{id}/question-types")
    ApiResponse<Catalog> catalog(@PathVariable long id) {
        return ApiResponse.of(service.catalog(id));
    }

    @PatchMapping("/courses/{id}/question-types/{typeCode}")
    ApiResponse<TypeName> rename(@PathVariable long id, @PathVariable String typeCode,
                                 @RequestBody Map<String, Object> body) {
        return ApiResponse.of(service.rename(id, typeCode, body));
    }

    @GetMapping("/questions")
    ApiResponse<PageResult<Summary>> list(@RequestParam long courseId,
                                          @RequestParam(required = false) String typeCode,
                                          @RequestParam(required = false) String difficulty,
                                          @RequestParam(required = false) String status,
                                          @RequestParam(defaultValue = "") String q,
                                          @RequestParam(defaultValue = "1") int page,
                                          @RequestParam(defaultValue = "20") int pageSize) {
        return ApiResponse.of(service.list(courseId, typeCode, difficulty, status, q, page, pageSize));
    }

    @PostMapping("/questions")
    ApiResponse<Summary> create(@RequestBody Map<String, Object> body) {
        return ApiResponse.of(service.create(body));
    }

    @GetMapping("/questions/{id}")
    ApiResponse<Detail> detail(@PathVariable long id, @RequestParam long courseId) {
        return ApiResponse.of(service.detail(courseId, id));
    }

    @GetMapping("/questions/{id}/versions")
    ApiResponse<QuestionHistory.Page> versions(@PathVariable long id, @RequestParam long courseId,
                                               @RequestParam(defaultValue = "1") int page,
                                               @RequestParam(defaultValue = "20") int pageSize,
                                               @RequestParam(required = false) Integer beforeVersion) {
        return ApiResponse.of(history.list(courseId, id, page, pageSize, beforeVersion));
    }

    @GetMapping("/questions/{id}/versions/{version}")
    ApiResponse<QuestionHistory.Detail> version(@PathVariable long id, @RequestParam long courseId,
                                                @PathVariable String version) {
        if (!version.matches("[1-9][0-9]{0,9}")) throw ApiException.invalid("版本号不合法");
        int number;
        try {
            number = Integer.parseInt(version);
        } catch (NumberFormatException e) {
            throw ApiException.invalid("版本号不合法");
        }
        return ApiResponse.of(history.detail(courseId, id, number));
    }

    @PatchMapping("/questions/{id}")
    ApiResponse<Summary> revise(@PathVariable long id, @RequestBody Map<String, Object> body) {
        return ApiResponse.of(service.revise(id, body));
    }

    @PatchMapping("/questions/{id}/status")
    ApiResponse<Summary> changeStatus(@PathVariable long id, @RequestBody Map<String, Object> body) {
        return ApiResponse.of(service.changeStatus(id, body));
    }

    @ExceptionHandler(QuestionInput.Invalid.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    ErrorBody invalid(QuestionInput.Invalid e) {
        return new ErrorBody("INVALID_INPUT", e.getMessage(), Map.of(e.field, e.getMessage()), MDC.get("requestId"));
    }
}
