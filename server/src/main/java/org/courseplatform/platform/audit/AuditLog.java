package org.courseplatform.platform.audit;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface AuditLog {
    @Insert("INSERT INTO audit_log(actor_id, action, object_type, object_id, detail) VALUES(#{actor},#{action},#{type},#{object},#{detail})")
    void record(@Param("actor") long actor, @Param("action") String action, @Param("type") String type, @Param("object") String object, @Param("detail") String detail);
}
