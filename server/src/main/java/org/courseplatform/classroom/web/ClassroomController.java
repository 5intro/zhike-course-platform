package org.courseplatform.classroom.web;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.courseplatform.classroom.api.ClassView;
import org.courseplatform.classroom.application.ClassroomService;
import org.courseplatform.classroom.infrastructure.ClassroomMapper;
import org.courseplatform.course.api.CourseView;
import org.courseplatform.platform.web.ApiResponse;
import org.courseplatform.platform.web.PageResult;
import org.springframework.web.bind.annotation.*;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

@RestController @RequestMapping("/api/v1")
public class ClassroomController {
    private final ClassroomService service;
    public ClassroomController(ClassroomService service) { this.service=service; }
    public record Input(@NotBlank @Size(max=100) String name,@NotBlank @Size(max=20) String grade,@NotBlank @Size(max=100) String major,@NotNull LocalDate foundedOn) {}
    public record AddMember(@NotBlank @Pattern(regexp="[A-Za-z0-9_-]{1,40}") String studentNo) {}
    public record LinkClass(@NotBlank @Pattern(regexp="[1-9][0-9]{0,17}") String classId) {}
    @GetMapping("/classes") ApiResponse<PageResult<ClassView>> list(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize,@RequestParam(defaultValue="") String grade) { return ApiResponse.of(service.list(page,pageSize,grade)); }
    @PostMapping("/classes") ApiResponse<ClassView> create(@Valid @RequestBody Input c) { return ApiResponse.of(service.create(c.name(),c.grade(),c.major(),c.foundedOn())); }
    @GetMapping("/classes/{id}") ApiResponse<ClassView> detail(@PathVariable long id) { return ApiResponse.of(service.detail(id)); }
    @GetMapping("/classes/{id}/courses") ApiResponse<List<CourseView>> classCourses(@PathVariable long id) { return ApiResponse.of(service.classCourses(id)); }
    @GetMapping("/classes/{id}/members") ApiResponse<PageResult<ClassroomMapper.Member>> members(@PathVariable long id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize) { return ApiResponse.of(service.members(id,page,pageSize)); }
    @PostMapping("/classes/{id}/members") ApiResponse<Map<String,Boolean>> add(@PathVariable long id,@Valid @RequestBody AddMember c) { service.add(id,c.studentNo());return ApiResponse.of(Map.of("added",true)); }
    @DeleteMapping("/classes/{id}/members/{studentId}") ApiResponse<Map<String,Boolean>> remove(@PathVariable long id,@PathVariable long studentId) { service.remove(id,studentId);return ApiResponse.of(Map.of("removed",true)); }
    @GetMapping("/courses/{id}/classes") ApiResponse<List<ClassView>> courseClasses(@PathVariable long id) { return ApiResponse.of(service.courseClasses(id)); }
    @PostMapping("/courses/{id}/classes") ApiResponse<Map<String,Boolean>> link(@PathVariable long id,@Valid @RequestBody LinkClass c) { service.link(id,Long.parseLong(c.classId()));return ApiResponse.of(Map.of("linked",true)); }
}
