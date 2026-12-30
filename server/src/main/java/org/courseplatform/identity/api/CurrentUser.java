package org.courseplatform.identity.api;

import org.courseplatform.platform.web.ApiException;
import org.springframework.security.core.context.SecurityContextHolder;

public record CurrentUser(long id, String role) {
    public interface Principal { long id(); String role(); }
    public static CurrentUser get() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof Principal user)) throw new ApiException(401, "UNAUTHENTICATED", "请先登录");
        return new CurrentUser(user.id(), user.role());
    }
    public void require(String expected) {
        if (!role.equals(expected)) throw new ApiException(403, "FORBIDDEN", "没有此操作权限");
    }
}
