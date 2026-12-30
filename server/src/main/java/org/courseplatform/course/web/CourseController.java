package org.courseplatform.course.web;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.course.application.CourseService;
import org.courseplatform.platform.web.ApiResponse;
import org.courseplatform.platform.web.PageResult;
import org.springframework.web.bind.annotation.*;
import java.util.Map;

@RestController @RequestMapping("/api/v1/courses")
public class CourseController {
    private final CourseService service;
    public CourseController(CourseService service) { this.service=service; }
    public record Input(@NotBlank @Size(max=40) String code,@NotBlank @Size(max=40) String term,@NotBlank @Size(max=120) String title,
                        @NotNull @Size(max=2000) String intro,@NotNull @Size(max=20000) String syllabus,@Min(0) int version) {}
    @GetMapping ApiResponse<PageResult<CourseView>> list(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize,@RequestParam(defaultValue="") String q) { return ApiResponse.of(service.list(page,pageSize,q)); }
    @GetMapping("/{id}") ApiResponse<CourseView> detail(@PathVariable long id) { return ApiResponse.of(service.visible(id)); }
    @PostMapping ApiResponse<CourseView> create(@Valid @RequestBody Input c) { return ApiResponse.of(service.create(c.code(),c.term(),c.title(),c.intro(),c.syllabus())); }
    @PatchMapping("/{id}") ApiResponse<CourseView> update(@PathVariable long id,@Valid @RequestBody Input c) { return ApiResponse.of(service.update(id,c.code(),c.term(),c.title(),c.intro(),c.syllabus(),c.version())); }
    @PostMapping("/{id}/open") ApiResponse<CourseView> open(@PathVariable long id) { return ApiResponse.of(service.open(id)); }
    @PostMapping("/{id}/archive") ApiResponse<CourseView> archive(@PathVariable long id) { return ApiResponse.of(service.archive(id)); }
    @DeleteMapping("/{id}") ApiResponse<Map<String,Boolean>> delete(@PathVariable long id) { service.delete(id); return ApiResponse.of(Map.of("deleted",true)); }
}
