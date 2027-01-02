package org.courseplatform.exam.application;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import org.courseplatform.exam.domain.ExamModels.Detail;
import org.courseplatform.exam.infrastructure.ExamRequestMapper;
import org.courseplatform.exam.infrastructure.ExamRequestMapper.Request;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

@Service
class ExamRequests {
    private static final Pattern KEY = Pattern.compile("[A-Za-z0-9._:-]{1,100}");
    private final ExamRequestMapper requests;
    private final ObjectMapper json;
    private final Clock clock;

    ExamRequests(ExamRequestMapper requests, ObjectMapper json, Clock clock) {
        this.requests = requests;
        this.json = json;
        this.clock = clock;
    }

    /** Call after authorizing the object and locking the course/exam. The mutation and receipt share a transaction. */
    @Transactional(propagation = Propagation.MANDATORY)
    public Detail execute(String scope, String key, Object body, Supplier<Detail> mutate) {
        if (key == null || !KEY.matcher(key).matches()) throw ApiException.invalid("操作请求编号无效");
        var now = clock.instant();
        var request = new Request(CurrentUser.get().id(), scope, key, digest(body), now, now.plus(24, ChronoUnit.HOURS));
        if (requests.reserve(request) == 1) {
            var response = mutate.get();
            requests.complete(request, json.writeValueAsString(response));
            return response;
        }
        var existing = requests.fetch(request);
        if (existing == null || !request.digest().equals(existing.requestDigest())) {
            throw ApiException.conflict("操作请求编号已用于不同内容，请重新提交");
        }
        return json.readValue(existing.response(), Detail.class);
    }

    @Scheduled(fixedDelay = 600000)
    void purge() {
        requests.purgeExpired(clock.instant());
    }

    private String digest(Object body) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(body)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
