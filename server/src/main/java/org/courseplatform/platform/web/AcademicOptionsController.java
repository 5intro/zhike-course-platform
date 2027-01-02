package org.courseplatform.platform.web;

import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
public class AcademicOptionsController {
    @GetMapping("/academic-options")
    public ApiResponse<AcademicOptions> options() {
        return ApiResponse.of(AcademicOptions.current());
    }
}
