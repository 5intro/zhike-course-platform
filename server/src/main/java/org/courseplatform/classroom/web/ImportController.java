package org.courseplatform.classroom.web;

import org.courseplatform.classroom.application.ImportService;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import java.nio.charset.StandardCharsets;

@RestController @RequestMapping("/api/v1/student-imports")
public class ImportController {
    private final ImportService service;
    public ImportController(ImportService service) { this.service=service; }
    @GetMapping("/template") ResponseEntity<byte[]> template() {
        CurrentUser.get().require("TEACHER");
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=student-template.csv")
            .contentType(new MediaType("text","csv",StandardCharsets.UTF_8)).body("\uFEFF学号,姓名\r\n001001,示例学生\r\n".getBytes(StandardCharsets.UTF_8));
    }
    @PostMapping(value="/preview",consumes=MediaType.MULTIPART_FORM_DATA_VALUE) ApiResponse<ImportService.Preview> preview(@RequestParam long courseId,@RequestParam long classId,@RequestParam MultipartFile file) { return ApiResponse.of(service.preview(courseId,classId,file)); }
    @GetMapping("/{id}") ApiResponse<ImportService.Preview> get(@PathVariable long id) { return ApiResponse.of(service.get(id)); }
    @PostMapping("/{id}/confirm") ApiResponse<ImportService.Result> confirm(@PathVariable long id,@RequestHeader("Idempotency-Key") String key) { return ApiResponse.of(service.confirm(id,key)); }
}
