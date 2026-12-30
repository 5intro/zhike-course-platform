package org.courseplatform.identity.application;

import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.identity.api.IdentityPort;
import org.courseplatform.identity.infrastructure.UserMapper;
import org.courseplatform.identity.infrastructure.UserRow;
import org.courseplatform.platform.audit.AuditLog;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.platform.web.PageResult;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.security.SecureRandom;
import java.util.Base64;

@Service
public class IdentityService implements IdentityPort {
    public record Profile(String id, String loginName, String studentNo, String displayName, String role, String status, boolean mustChangePassword) {}
    private final UserMapper users;
    private final PasswordEncoder passwords;
    private final AuditLog audit;
    private final SecureRandom random = new SecureRandom();
    public IdentityService(UserMapper users, PasswordEncoder passwords, AuditLog audit) { this.users = users; this.passwords = passwords; this.audit = audit; }
    private Profile view(UserRow row) { return new Profile(Long.toString(row.id()), row.loginName(), row.studentNo(), row.displayName(), row.role(), row.status(), row.mustChangePassword()); }
    public Profile me() { return view(users.byId(CurrentUser.get().id())); }
    public PageResult<Profile> list(int page, int size) {
        CurrentUser.get().require("ADMIN"); int offset = PageResult.offset(page, size);
        return new PageResult<>(users.list(size, offset).stream().map(this::view).toList(), users.count(), page, size);
    }
    @Transactional public void register(String login, String name, String password) {
        validatePasswordBytes(password);
        if (users.byLogin(login) != null) throw ApiException.conflict("登录名已存在");
        long id = users.insert(login, null, name, passwords.encode(password), "TEACHER", "PENDING", false);
        audit.record(id, "TEACHER_REGISTERED", "USER", Long.toString(id), "待管理员审核");
    }
    @Transactional public void updateProfile(String name) { long id = CurrentUser.get().id(); users.profile(id, name); audit.record(id, "PROFILE_UPDATED", "USER", Long.toString(id), "修改姓名"); }
    @Transactional public void changePassword(String oldPassword, String newPassword) {
        validatePasswordBytes(oldPassword);
        validatePasswordBytes(newPassword);
        long id = CurrentUser.get().id(); UserRow row = users.byId(id);
        if (!passwords.matches(oldPassword, row.passwordHash())) throw ApiException.invalid("原密码不正确");
        if (oldPassword.equals(newPassword)) throw ApiException.invalid("新密码必须与原密码不同");
        if (users.password(id, passwords.encode(newPassword), false, row.credentialVersion()) != 1) throw ApiException.conflict("密码已变更，请重新登录");
        audit.record(id, "PASSWORD_CHANGED", "USER", Long.toString(id), "旧会话失效");
    }
    @Transactional public void changeStatus(long id, String target) {
        var actor = CurrentUser.get(); actor.require("ADMIN");
        if (id == actor.id()) throw ApiException.invalid("不能变更自己的账号状态");
        var row = users.byId(id); if (row == null) throw ApiException.missing();
        boolean allowed = switch (row.status()) {
            case "PENDING" -> target.equals("ACTIVE") || target.equals("REJECTED");
            case "ACTIVE" -> target.equals("DISABLED");
            case "DISABLED", "REJECTED" -> target.equals("ACTIVE");
            default -> false;
        };
        if (!allowed) throw ApiException.conflict("不支持此状态转换");
        if (users.status(id, row.status(), target) != 1) throw ApiException.conflict("账号状态已变更");
        audit.record(actor.id(), "STATUS_CHANGED", "USER", Long.toString(id), row.status() + " -> " + target);
    }
    @Transactional public String resetPassword(long id) {
        var actor = CurrentUser.get(); actor.require("ADMIN");
        var row = users.byId(id); if (row == null) throw ApiException.missing();
        String secret = secret();
        if (users.password(id, passwords.encode(secret), true, row.credentialVersion()) != 1) throw ApiException.conflict("账号已变更，请刷新");
        audit.record(actor.id(), "PASSWORD_RESET", "USER", Long.toString(id), "初始密码仅在本次响应中返回");
        return secret;
    }
    public Student findStudent(String number) {
        UserRow row = users.byStudentNo(number);
        return row == null ? null : new Student(row.id(), row.studentNo(), row.displayName());
    }
    public boolean loginExists(String login) { return users.byLogin(login) != null; }
    public PreparedStudent prepareStudent(String number, String name) {
        String secret = secret();
        return new PreparedStudent(number, name, passwords.encode(secret), secret);
    }
    @Transactional public CreatedStudent createStudent(PreparedStudent prepared) {
        long id = users.insert(prepared.studentNo(), prepared.studentNo(), prepared.name(), prepared.passwordHash(), "STUDENT", "ACTIVE", true);
        return new CreatedStudent(new Student(id, prepared.studentNo(), prepared.name()), prepared.initialPassword());
    }
    private String secret() { byte[] bytes = new byte[18]; random.nextBytes(bytes); return "Zk_" + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    private void validatePasswordBytes(String password) {
        if(password.getBytes(java.nio.charset.StandardCharsets.UTF_8).length>72) throw ApiException.invalid("密码UTF-8长度不能超过72字节，请减少多字节字符");
    }
}
