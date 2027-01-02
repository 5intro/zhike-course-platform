package org.courseplatform.experiment.application;

import org.courseplatform.experiment.infrastructure.LabIdempotencyMapper;
import org.courseplatform.platform.web.ApiException;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

@Component
class LabIdempotency {
    record Request(long actor, String scope, String key, String hash) {}

    private final LabIdempotencyMapper records;
    private final ObjectMapper json;

    LabIdempotency(LabIdempotencyMapper records, ObjectMapper json) {
        this.records = records;
        this.json = json;
    }

    Request request(long actor, String scope, String key, Object payload) {
        if (key == null || !key.matches("[A-Za-z0-9._:-]{1,100}")) {
            throw ApiException.invalid("请求幂等键格式不正确");
        }
        try {
            var hash = MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(payload));
            return new Request(actor, scope, key, HexFormat.of().formatHex(hash));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    /** The caller serializes operations for this scope in the same transaction. */
    Long existing(Request request) {
        var row = records.find(request.actor(), request.scope(), request.key());
        if (row == null) return null;
        if (!row.requestHash().equals(request.hash())) {
            throw ApiException.conflict("已使用的请求键与本次内容不同");
        }
        return row.objectId();
    }

    void save(Request request, long id) {
        records.save(request.actor(), request.scope(), request.key(), request.hash(), id);
    }
}
