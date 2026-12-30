package org.courseplatform.identity.infrastructure;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.courseplatform.platform.web.Errors;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.Set;
import org.springframework.dao.DataAccessException;

public class SessionGuard extends OncePerRequestFilter {
    private final UserMapper users; private final ObjectMapper json;
    private static final Set<String> PASSWORD_PATHS = Set.of("/api/v1/me", "/api/v1/me/password", "/api/v1/auth/logout", "/api/v1/auth/csrf");
    public SessionGuard(UserMapper users, ObjectMapper json) { this.users = users; this.json = json; }
    @Override protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof SessionUser user) {
            UserRow current;
            try { current = users.byId(user.id()); }
            catch (DataAccessException e) { Errors.write(res, json, 503, "DATABASE_UNAVAILABLE", "暂时无法验证账号状态，请稍后重试"); return; }
            if (current == null || !current.status().equals("ACTIVE") || current.credentialVersion() != user.credentialVersion()) {
                SecurityContextHolder.clearContext(); var session = req.getSession(false); if (session != null) session.invalidate();
                Errors.write(res, json, 401, "SESSION_EXPIRED", "账号状态或凭据已变更，请重新登录"); return;
            }
            if (current.mustChangePassword() && !PASSWORD_PATHS.contains(req.getRequestURI())) {
                Errors.write(res, json, 403, "PASSWORD_CHANGE_REQUIRED", "请先修改初始密码"); return;
            }
        }
        chain.doFilter(req, res);
    }
}
