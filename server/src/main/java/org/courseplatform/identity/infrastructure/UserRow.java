package org.courseplatform.identity.infrastructure;

public record UserRow(long id, String loginName, String studentNo, String displayName, String passwordHash,
                      String role, String status, boolean mustChangePassword, long credentialVersion) {}
