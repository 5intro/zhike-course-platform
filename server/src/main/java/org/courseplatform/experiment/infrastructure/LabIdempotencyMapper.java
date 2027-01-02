package org.courseplatform.experiment.infrastructure;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface LabIdempotencyMapper {
    record Recorded(String requestHash, long objectId) {}

    @Select("""
            SELECT request_hash,object_id FROM lab_idempotency
            WHERE actor_id=#{actor} AND scope=#{scope} AND request_key=#{key}
            """)
    Recorded find(@Param("actor") long actor, @Param("scope") String scope, @Param("key") String key);

    @Insert("""
            INSERT INTO lab_idempotency(actor_id,scope,request_key,request_hash,object_id)
            VALUES(#{actor},#{scope},#{key},#{hash},#{object})
            """)
    void save(@Param("actor") long actor, @Param("scope") String scope, @Param("key") String key,
              @Param("hash") String hash, @Param("object") long object);
}
