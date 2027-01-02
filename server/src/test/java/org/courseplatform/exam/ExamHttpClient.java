package org.courseplatform.exam;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.UUID;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

final class ExamHttpClient {
    private final int port;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder()
        .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).connectTimeout(Duration.ofSeconds(5)).build();
    private String header;
    private String token;

    ExamHttpClient(int port, ObjectMapper json) {
        this.port = port;
        this.json = json;
    }

    ExamHttpClient login(String username, String password) throws Exception {
        csrf();
        String params = "username=" + URLEncoder.encode(username, StandardCharsets.UTF_8)
            + "&password=" + URLEncoder.encode(password, StandardCharsets.UTF_8);
        var response = send("POST", "/auth/login", params, "application/x-www-form-urlencoded", null);
        assertEquals(200, response.statusCode(), "login");
        csrf();
        return this;
    }

    private HttpResponse<String> send(String method, String path, String body, String contentType,
                                      String requestKey) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/v1" + path))
            .timeout(Duration.ofSeconds(30))
            .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
        if (!"GET".equals(method) && header != null) request.header(header, token);
        if (body != null) request.header("Content-Type", contentType);
        if (requestKey != null) request.header("Idempotency-Key", requestKey);
        return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private void csrf() throws Exception {
        var values = data("GET", "/auth/csrf", null);
        header = values.path("headerName").asString();
        token = values.path("token").asString();
    }

    JsonNode expect(int code, String method, String path, Object body) throws Exception {
        return expect(code, method, path, body, UUID.randomUUID().toString());
    }

    JsonNode expect(int code, String method, String path, Object body, String key) throws Exception {
        var result = send(method, path, body == null ? null : json.writeValueAsString(body), "application/json", key);
        assertEquals(code, result.statusCode(), () -> method + " " + path + " " + result.body());
        return json.readTree(result.body());
    }

    JsonNode data(String method, String path, Object body) throws Exception {
        return expect(200, method, path, body).path("data");
    }
}
