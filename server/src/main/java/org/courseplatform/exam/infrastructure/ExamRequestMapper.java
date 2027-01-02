package org.courseplatform.exam.infrastructure;

import java.time.Instant;
import org.apache.ibatis.annotations.*;

@Mapper
public interface ExamRequestMapper {
    record Request(long actorId, String scope, String key, String digest, Instant now, Instant expiresAt) {}
    record Result(String requestDigest, String response) {}

    @Insert("""
        INSERT INTO exam_request(actor_id, scope, request_key, request_digest, expires_at)
        VALUES (#{actorId}, #{scope}, #{key}, #{digest}, #{expiresAt})
        ON CONFLICT (actor_id, scope, request_key) DO UPDATE
        SET request_digest = EXCLUDED.request_digest, expires_at = EXCLUDED.expires_at, response = NULL
        WHERE exam_request.expires_at <= #{now}
        """)
    int reserve(Request request);

    @Select("""
        SELECT request_digest, response::text AS response FROM exam_request
        WHERE actor_id = #{actorId} AND scope = #{scope} AND request_key = #{key}
        """)
    Result fetch(Request request);

    @Update("""
        UPDATE exam_request SET response = CAST(#{response} AS jsonb)
        WHERE actor_id = #{request.actorId} AND scope = #{request.scope} AND request_key = #{request.key}
        """)
    void complete(@Param("request") Request request, @Param("response") String response);

    @Delete("""
        DELETE FROM exam_request WHERE (actor_id, scope, request_key) IN (
            SELECT actor_id, scope, request_key FROM exam_request
            WHERE expires_at <= #{now} ORDER BY expires_at LIMIT 200 FOR UPDATE SKIP LOCKED
        )
        """)
    int purgeExpired(Instant now);
}
