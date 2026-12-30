package org.courseplatform.identity.application;

import org.courseplatform.identity.infrastructure.UserMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class AdminBootstrap implements ApplicationRunner {
    private final UserMapper users; private final PasswordEncoder passwords;
    @Value("${app.bootstrap.enabled}") boolean enabled;
    @Value("${app.bootstrap.username}") String username;
    @Value("${app.bootstrap.password}") String password;
    public AdminBootstrap(UserMapper users, PasswordEncoder passwords) { this.users = users; this.passwords = passwords; }
    @Override @Transactional public void run(ApplicationArguments args) {
        if (!enabled || users.adminCount() > 0) return;
        if (!username.matches("[A-Za-z][A-Za-z0-9_.-]{2,39}") || password.length() < 12 || password.length() > 64 || password.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)
            throw new IllegalStateException("Provide a valid BOOTSTRAP_ADMIN_USER and 12-64 character BOOTSTRAP_ADMIN_PASSWORD");
        users.insert(username,null,"系统管理员",passwords.encode(password),"ADMIN","ACTIVE",true);
    }
}
