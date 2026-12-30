package org.courseplatform.identity.api;

public interface IdentityPort {
    record Student(long id, String studentNo, String name) {}
    record CreatedStudent(Student student, String initialPassword) {}
    record PreparedStudent(String studentNo, String name, String passwordHash, String initialPassword) {}
    Student findStudent(String studentNo);
    boolean loginExists(String loginName);
    PreparedStudent prepareStudent(String studentNo, String name);
    CreatedStudent createStudent(PreparedStudent prepared);
}
