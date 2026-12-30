package org.courseplatform.identity.infrastructure;

import org.courseplatform.identity.api.CurrentUser;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;
import java.util.Collection;
import java.util.List;

public record SessionUser(long id, String loginName, String passwordHash, String role, String status, long credentialVersion)
        implements UserDetails, CurrentUser.Principal {
    public static SessionUser from(UserRow row) { return new SessionUser(row.id(), row.loginName(), row.passwordHash(), row.role(), row.status(), row.credentialVersion()); }
    public Collection<? extends GrantedAuthority> getAuthorities() { return List.of(new SimpleGrantedAuthority("ROLE_" + role)); }
    public String getPassword() { return passwordHash; }
    public String getUsername() { return loginName; }
    public boolean isEnabled() { return status.equals("ACTIVE"); }
}
