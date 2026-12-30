package org.courseplatform.identity.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.courseplatform.identity.application.IdentityService;
import org.courseplatform.platform.web.ApiResponse;
import org.courseplatform.platform.web.PageResult;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;
import java.util.Map;

@RestController @RequestMapping("/api/v1")
public class IdentityController {
    private final IdentityService service;
    public IdentityController(IdentityService service) { this.service = service; }
    public record Registration(@Pattern(regexp="[A-Za-z][A-Za-z0-9_.-]{2,39}") @NotBlank String loginName,
                               @NotBlank @Size(max=80) String displayName, @NotBlank @Size(min=12,max=64) String password) {}
    public record Name(@NotBlank @Size(max=80) String displayName) {}
    public record Password(@NotBlank @Size(max=64) String oldPassword, @NotBlank @Size(min=12,max=64) String newPassword) {}
    public record Status(@Pattern(regexp="ACTIVE|DISABLED|REJECTED") @NotBlank String status) {}
    @GetMapping("/auth/csrf") ApiResponse<Map<String,String>> csrf(CsrfToken token) { return ApiResponse.of(Map.of("token",token.getToken(),"headerName",token.getHeaderName())); }
    @GetMapping("/health") ApiResponse<Map<String,String>> health() { return ApiResponse.of(Map.of("status","UP")); }
    @PostMapping("/teacher-registrations") ApiResponse<Map<String,String>> register(@Valid @RequestBody Registration input) { service.register(input.loginName(),input.displayName().strip(),input.password()); return ApiResponse.of(Map.of("status","PENDING")); }
    @GetMapping("/me") ApiResponse<IdentityService.Profile> me() { return ApiResponse.of(service.me()); }
    @PatchMapping("/me") ApiResponse<IdentityService.Profile> profile(@Valid @RequestBody Name input) { service.updateProfile(input.displayName().strip()); return ApiResponse.of(service.me()); }
    @PostMapping("/me/password") ApiResponse<Map<String,Boolean>> password(@Valid @RequestBody Password input, HttpServletRequest req) {
        service.changePassword(input.oldPassword(),input.newPassword()); SecurityContextHolder.clearContext();
        var session = req.getSession(false); if (session != null) session.invalidate();
        return ApiResponse.of(Map.of("loginRequired",true));
    }
    @GetMapping("/admin/users") ApiResponse<PageResult<IdentityService.Profile>> users(@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize) { return ApiResponse.of(service.list(page,pageSize)); }
    @PatchMapping("/admin/users/{id}/status") ApiResponse<Map<String,Boolean>> status(@PathVariable long id,@Valid @RequestBody Status input) { service.changeStatus(id,input.status()); return ApiResponse.of(Map.of("updated",true)); }
    @PostMapping("/admin/users/{id}/password-reset") ApiResponse<Map<String,String>> reset(@PathVariable long id) { return ApiResponse.of(Map.of("initialPassword",service.resetPassword(id))); }
}
