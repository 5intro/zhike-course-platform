package org.courseplatform.identity.infrastructure;

import org.apache.ibatis.annotations.*;
import java.util.List;

@Mapper
public interface UserMapper {
    String FIELDS = "id,login_name,student_no,display_name,password_hash,role,status,must_change_password,credential_version";
    @Select("SELECT " + FIELDS + " FROM app_user WHERE login_name=#{name}") UserRow byLogin(String name);
    @Select("SELECT " + FIELDS + " FROM app_user WHERE id=#{id}") UserRow byId(long id);
    @Select("SELECT " + FIELDS + " FROM app_user WHERE student_no=#{number}") UserRow byStudentNo(String number);
    @Select("SELECT " + FIELDS + " FROM app_user ORDER BY id DESC LIMIT #{limit} OFFSET #{offset}")
    List<UserRow> list(@Param("limit") int limit, @Param("offset") int offset);
    @Select("SELECT count(*) FROM app_user") long count();
    @Select("SELECT count(*) FROM app_user WHERE role='ADMIN'") long adminCount();
    @Select(value = "INSERT INTO app_user(login_name,student_no,display_name,password_hash,role,status,must_change_password) VALUES(#{login},#{studentNo},#{name},#{hash},#{role},#{status},#{forceChange}) RETURNING id", affectData = true)
    long insert(@Param("login") String login, @Param("studentNo") String studentNo, @Param("name") String name,
                @Param("hash") String hash, @Param("role") String role, @Param("status") String status, @Param("forceChange") boolean forceChange);
    @Update("UPDATE app_user SET password_hash=#{hash},must_change_password=#{force},credential_version=credential_version+1 WHERE id=#{id} AND credential_version=#{version}")
    int password(@Param("id") long id, @Param("hash") String hash, @Param("force") boolean force, @Param("version") long version);
    @Update("UPDATE app_user SET status=#{status},credential_version=credential_version+1 WHERE id=#{id} AND status=#{previous}")
    int status(@Param("id") long id, @Param("previous") String previous, @Param("status") String status);
    @Update("UPDATE app_user SET display_name=#{name} WHERE id=#{id}") void profile(@Param("id") long id, @Param("name") String name);
}
