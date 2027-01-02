package org.courseplatform.experiment.infrastructure;

import org.courseplatform.experiment.application.RunnerPort;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.Proxy;
import java.net.ProxySelector;
import java.net.SocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

@Component
class HttpRunnerClient implements RunnerPort {
    private static final int RESULT_LIMIT = 8 * 1024 * 1024;
    private static final Duration TIMEOUT = Duration.ofSeconds(5);
    private final HttpClient http;
    private final ObjectMapper json;
    private final URI origin;
    private final String token;

    record Health(boolean ready) {}
    record Started(String token) {}

    HttpRunnerClient(ObjectMapper json,
                     @Value("${app.lab.runner-enabled:false}") boolean enabled,
                     @Value("${app.lab.runner-origin:}") String origin,
                     @Value("${app.lab.runner-bearer:}") String token) {
        this.json = json;
        this.token = enabled ? token : "";
        this.origin = enabled ? validateOrigin(origin) : null;
        if (enabled && !token.matches("[A-Za-z0-9._~+/=-]{32,256}")) {
            throw new IllegalStateException("Enable the lab runner only with a valid private service token");
        }
        this.http = enabled ? HttpClient.newBuilder().connectTimeout(TIMEOUT)
                .followRedirects(HttpClient.Redirect.NEVER).proxy(new DirectConnection()).build() : null;
    }

    @Override
    public boolean configured() {
        return origin != null;
    }

    @Override
    public boolean ready() {
        if (!configured()) return false;
        try {
            return parse(send(request("/internal/health").GET().build(), 16384), Health.class).ready();
        } catch (TransportFailure ignored) {
            return false;
        }
    }

    @Override
    public String start(Request request) throws TransportFailure {
        byte[] body;
        try {
            body = json.writeValueAsBytes(request);
        } catch (RuntimeException e) {
            throw new TransportFailure();
        }
        var response = send(request("/internal/jobs").POST(HttpRequest.BodyPublishers.ofByteArray(body)).build(), 16384);
        var token = parse(response, Started.class).token();
        if (!validJobToken(token)) throw new TransportFailure();
        return token;
    }

    @Override
    public Result status(String token) throws TransportFailure {
        if (!validJobToken(token)) throw new TransportFailure();
        return parse(send(request("/internal/jobs/" + token).GET().build(), RESULT_LIMIT), Result.class);
    }

    private static boolean validJobToken(String token) {
        return token != null && token.matches("[A-Za-z0-9_-]{1,160}");
    }

    private static URI validateOrigin(String value) {
        try {
            var uri = URI.create(value);
            if ("https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null
                    && (uri.getPath().isEmpty() || uri.getPath().equals("/"))
                    && uri.getQuery() == null && uri.getFragment() == null) {
                return uri;
            }
        } catch (IllegalArgumentException ignored) {
            // Do not echo configuration values in a startup failure.
        }
        throw new IllegalStateException("Lab runner requires a private HTTPS origin");
    }

    private HttpRequest.Builder request(String path) throws TransportFailure {
        if (!configured()) throw new TransportFailure();
        return HttpRequest.newBuilder(origin.resolve(path)).timeout(TIMEOUT)
                .header("Authorization", "Bearer " + token)
                .header("Content-Type", "application/json").header("Accept", "application/json");
    }

    private byte[] send(HttpRequest request, int limit) throws TransportFailure {
        var future = http.sendAsync(request, ignored -> new BoundedBody(limit));
        try {
            var response = future.get(TIMEOUT.toSeconds() + 1, TimeUnit.SECONDS);
            switch (response.statusCode()) {
                case 200, 202 -> { return response.body(); }
                case 400, 401, 403, 409, 413 -> throw new TransportFailure(Issue.REJECTED);
                case 404 -> throw new TransportFailure(Issue.MISSING_JOB);
                default -> throw new TransportFailure();
            }
        } catch (InterruptedException e) {
            future.cancel(true);
            Thread.currentThread().interrupt();
            throw new TransportFailure();
        } catch (ExecutionException | TimeoutException | RuntimeException e) {
            future.cancel(true);
            throw new TransportFailure();
        }
    }

    private <T> T parse(byte[] bytes, Class<T> type) throws TransportFailure {
        try {
            T value = json.readValue(bytes, type);
            if (value == null) throw new TransportFailure();
            return value;
        } catch (RuntimeException e) {
            // Jackson errors may quote internal data. Only propagate the transport classification.
            throw new TransportFailure();
        }
    }

    private static final class BoundedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final int limit;
        private final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        private final CompletableFuture<byte[]> body = new CompletableFuture<>();
        private Flow.Subscription subscription;

        BoundedBody(int limit) {
            this.limit = limit;
        }

        @Override public CompletionStage<byte[]> getBody() { return body; }

        @Override public void onSubscribe(Flow.Subscription subscription) {
            this.subscription = subscription;
            subscription.request(1);
        }

        @Override public void onNext(List<ByteBuffer> buffers) {
            for (var buffer : buffers) {
                if (buffer.remaining() > limit - bytes.size()) {
                    subscription.cancel();
                    body.completeExceptionally(new IllegalStateException("Runner response exceeds limit"));
                    return;
                }
                byte[] chunk = new byte[buffer.remaining()];
                buffer.get(chunk);
                bytes.writeBytes(chunk);
            }
            subscription.request(1);
        }

        @Override public void onError(Throwable error) { body.completeExceptionally(error); }
        @Override public void onComplete() { body.complete(bytes.toByteArray()); }
    }

    private static final class DirectConnection extends ProxySelector {
        @Override public List<Proxy> select(URI uri) { return List.of(Proxy.NO_PROXY); }
        @Override public void connectFailed(URI uri, SocketAddress address, IOException error) {
            // The HTTP transport reports a generic failure without exposing its private origin.
        }
    }
}
