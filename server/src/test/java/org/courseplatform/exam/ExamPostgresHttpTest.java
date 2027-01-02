package org.courseplatform.exam;

import static org.courseplatform.exam.api.ExamQuestionSource.Type.*;
import static org.junit.jupiter.api.Assertions.*;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import javax.sql.DataSource;
import org.courseplatform.bootstrap.CoursePlatformApplication;
import org.courseplatform.exam.api.ExamQuestionSource;
import org.courseplatform.platform.web.PageResult;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(classes = {CoursePlatformApplication.class, ExamPostgresHttpTest.Fixtures.class},
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.bootstrap.enabled=false",
        "spring.datasource.url=${EXAM_TEST_DB_URL}",
        "spring.datasource.username=${EXAM_TEST_DB_USER:postgres}",
        "spring.datasource.password=${EXAM_TEST_DB_PASSWORD:}",
        "app.exam.sweep-delay-ms=3600000"
    })
@EnabledIfEnvironmentVariable(named = "EXAM_TEST_DB_URL", matches = ".+")
class ExamPostgresHttpTest {
    private static final Instant OPENS = Instant.parse("2027-01-02T06:00:00Z");
    private static final Instant ENDS = OPENS.plusSeconds(600);
    private static final String PRIVATE_SOLUTION = "hidden-reference-key";

    @LocalServerPort int port;
    @Autowired JdbcTemplate sql;
    @Autowired DataSource dataSource;
    @Autowired ObjectMapper json;
    @Autowired MutableClock clock;
    @Autowired FixtureBank questions;
    @Autowired PasswordEncoder encoder;

    @Test
    void realDatabaseFreezesEligibilityRejectsStaleWritesAndReleasesExactlyOneScore() throws Exception {
        clock.set(OPENS.minusSeconds(60));
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String secret = UUID.randomUUID().toString();
        long teacherId = account("teacher", suffix, "TEACHER", secret);
        account("otherteacher", suffix, "TEACHER", secret);
        long studentId = account("student", suffix, "STUDENT", secret);
        long absentId = account("absent", suffix, "STUDENT", secret);
        long outsiderId = account("outsider", suffix, "STUDENT", secret);
        var teacher = session("teacher" + suffix, secret);
        var student = session("student" + suffix, secret);
        var absent = session("absent" + suffix, secret);
        var outsider = session("outsider" + suffix, secret);
        var otherTeacher = session("otherteacher" + suffix, secret);

        long courseId = dbId("INSERT INTO course(code,term,title,status) VALUES(?, 'T', 'Exam integration', 'OPEN') RETURNING id", suffix);
        sql.update("INSERT INTO course_teacher(course_id,teacher_id) VALUES (?,?)", courseId, teacherId);
        long classId = dbId("""
            INSERT INTO teaching_class(name, grade, major, head_teacher_id, founded_on)
            VALUES ('Exam class','1','CS',?,current_date) RETURNING id
            """, teacherId);
        sql.update("INSERT INTO course_class(course_id,class_id) VALUES(?,?)", courseId, classId);
        addStudent(courseId, classId, studentId);
        addStudent(courseId, classId, absentId);

        var ninetyNine = draft(courseId, classId, 39, 0);
        String createKey = UUID.randomUUID().toString();
        var created = teacher.expect(200, "POST", "/exams", ninetyNine, createKey).path("data");
        String exam = created.path("exam").path("id").asString();
        assertEquals(created, teacher.expect(200, "POST", "/exams", ninetyNine, createKey).path("data"));
        teacher.expect(409, "POST", "/exams", draft(courseId, classId, 40, 0), createKey);
        assertEquals(1L, sql.queryForObject("SELECT COUNT(*) FROM exam WHERE course_id = ?", Long.class, courseId));
        String examPath = "/exams/" + exam;
        teacher.expect(400, "POST", examPath + "/publish", Map.of("version", 0));
        var initialPreview = teacher.data("GET", examPath + "/preview", null);
        teacher.expect(400, "POST", examPath + "/publish", previewProof(0, initialPreview));
        assertUnpublished(exam);
        teacher.data("PATCH", examPath, draft(courseId, classId, 40, 0));
        teacher.expect(409, "PATCH", examPath, draft(courseId, classId, 40, 0));
        verifyPublicationGuard(teacher, exam, examPath);
        assertEquals(2L, sql.queryForObject("SELECT COUNT(*) FROM exam_recipient WHERE exam_id = ?", Long.class, Long.parseLong(exam)));
        var preview = teacher.data("GET", examPath + "/preview", null);
        String choiceId = preview.get(0).path("id").asString();
        String essayId = preview.get(1).path("id").asString();
        assertEquals("201", preview.get(0).path("versionId").asString());

        sql.update("UPDATE class_member SET active = false WHERE class_id = ? AND student_id = ?", classId, studentId);
        addStudent(courseId, classId, outsiderId);
        outsider.expect(404, "GET", examPath, null);
        otherTeacher.expect(404, "GET", examPath + "/statistics", null);
        student.expect(403, "GET", examPath + "/preview", null);
        student.expect(409, "POST", examPath + "/attempts", null);

        clock.set(OPENS.plusSeconds(480));
        var starts = concurrent(20, () -> student.data("POST", examPath + "/attempts", null));
        String attempt = starts.getFirst().path("id").asString();
        String attemptPath = "/exam-attempts/" + attempt;
        assertTrue(starts.stream().allMatch(view -> attempt.equals(view.path("id").asString())));
        assertEquals(ENDS.toString(), starts.getFirst().path("deadlineAt").asString());
        assertFalse(starts.getFirst().toString().contains("answerKey"));
        assertFalse(starts.getFirst().toString().contains(PRIVATE_SOLUTION));
        absent.expect(404, "GET", attemptPath, null);
        student.expect(409, "GET", examPath + "/results/me", null);

        String answerPath = attemptPath + "/answers/" + choiceId;
        var saved = student.data("PUT", answerPath, Map.of("answer", Map.of("selectedOptionIds", List.of("a")), "version", 0));
        assertEquals(1, saved.path("version").asInt());
        student.expect(409, "PUT", answerPath, Map.of("answer", Map.of("selectedOptionIds", List.of("b")), "version", 0));
        var restored = student.data("GET", attemptPath, null).path("answers").get(0).path("answer");
        assertEquals("a", restored.path("selectedOptionIds").get(0).asString());
        assertFalse(restored.has("booleanValue"));
        firstSaveWhileStartingAgain(student, exam, attempt, essayId);

        clock.set(ENDS.minusMillis(1));
        student.data("PUT", attemptPath + "/answers/" + essayId,
            Map.of("answer", Map.of("text", "response at boundary"), "version", 1));
        clock.set(ENDS);
        student.expect(409, "PUT", answerPath, Map.of("answer", Map.of("selectedOptionIds", List.of("b")), "version", 1));
        var submissions = concurrent(20, () -> student.data("POST", attemptPath + "/submit", null));
        assertTrue(submissions.stream().allMatch(view -> "TIMEOUT".equals(view.path("submitReason").asString())));
        assertEquals(1L, sql.queryForObject("""
            SELECT COUNT(*) FROM audit_log WHERE action = 'EXAM_ATTEMPT_SEALED' AND object_id = ?
            """, Long.class, attempt));
        assertEquals("SUBMITTED", student.data("GET", attemptPath, null).path("status").asString());

        String gradingPath = examPath + "/attempts/" + attempt;
        var grading = teacher.data("GET", gradingPath, null);
        assertTrue(grading.path("attempt").path("totalScore").isNull());
        assertEquals(60, grading.path("questions").get(0).path("score").asInt());
        teacher.expect(409, "POST", examPath + "/results/publish", null);
        String gradePath = gradingPath + "/grades/" + essayId;
        teacher.expect(400, "PUT", gradePath, Map.of("score", 41, "reason", "out of range"));
        teacher.data("PUT", gradePath, Map.of("score", 20, "reason", "partial response"));
        teacher.data("PUT", gradePath, Map.of("score", 25, "reason", "corrected score"));
        assertEquals(2L, sql.queryForObject("SELECT COUNT(*) FROM exam_grade_revision WHERE attempt_id = ?", Long.class, Long.parseLong(attempt)));
        teacher.data("POST", examPath + "/results/publish", null);
        teacher.expect(409, "PUT", gradePath, Map.of("score", 24, "reason", "after release"));
        var result = student.data("GET", examPath + "/results/me", null);
        assertEquals(85, result.path("totalScore").asInt());
        assertTrue(result.toString().contains(PRIVATE_SOLUTION));
        assertEquals("ABSENT", absent.data("GET", examPath + "/results/me", null).path("attendance").asString());

        var statistics = teacher.data("GET", examPath + "/statistics", null);
        assertEquals(2, statistics.path("expected").asInt());
        assertEquals(1, statistics.path("absent").asInt());
        assertEquals(1, statistics.path("graded").asInt());
        assertEquals(85, statistics.path("average").asInt());
        assertEquals(100, statistics.path("passRate").asInt());
    }

    private void firstSaveWhileStartingAgain(Client student, String exam, String attempt, String question) throws Exception {
        long examId = Long.parseLong(exam);
        long attemptId = Long.parseLong(attempt);
        long questionId = Long.parseLong(question);
        // Pause the first save just after it acquires its attempt lock. A repeat start
        // takes the exam lock first and then waits for this existing attempt.
        try (var executor = Executors.newVirtualThreadPerTaskExecutor(); var writer = dataSource.getConnection()) {
            writer.setAutoCommit(false);
            try {
                int writerPid;
                try (var statement = writer.createStatement(); var rows = statement.executeQuery("SELECT pg_backend_pid()")) {
                    assertTrue(rows.next());
                    writerPid = rows.getInt(1);
                }
                try (var statement = writer.prepareStatement("SELECT id FROM exam_attempt WHERE id = ? FOR UPDATE")) {
                    statement.setLong(1, attemptId);
                    try (var rows = statement.executeQuery()) { assertTrue(rows.next()); }
                }
                var repeatedStart = executor.submit(() -> student.data("POST", "/exams/" + exam + "/attempts", null));
                awaitAttemptLockWait(writerPid);
                try (var statement = writer.createStatement()) {
                    statement.execute("SET LOCAL lock_timeout = '2s'");
                }
                // This insert's real exam_id foreign key requests KEY SHARE on the exam.
                try (var insert = writer.prepareStatement("""
                    INSERT INTO exam_answer(exam_id, attempt_id, question_id, answer, version, saved_at)
                    VALUES (?, ?, ?, CAST(? AS jsonb), 1, ?)
                    """)) {
                    insert.setLong(1, examId);
                    insert.setLong(2, attemptId);
                    insert.setLong(3, questionId);
                    insert.setString(4, json.writeValueAsString(Map.of("text", "first save during repeat start")));
                    insert.setObject(5, clock.instant().atOffset(ZoneOffset.UTC));
                    assertEquals(1, insert.executeUpdate(), "The first answer insert should not wait for the exam lock");
                }
                writer.commit();
                var resumed = repeatedStart.get(5, TimeUnit.SECONDS);
                assertEquals(attempt, resumed.path("id").asString());
                assertEquals(2, resumed.path("answers").size());
                var saved = resumed.path("answers").get(1);
                assertEquals(question, saved.path("questionId").asString());
                assertEquals(1, saved.path("version").asInt());
            } finally {
                writer.rollback();
            }
        }
    }

    private void awaitAttemptLockWait(int writerPid) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        do {
            if (Boolean.TRUE.equals(sql.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM pg_stat_activity
                    WHERE datname = current_database() AND ? = ANY(pg_blocking_pids(pid))
                )
                """, Boolean.class, writerPid))) return;
            Thread.sleep(20);
        } while (System.nanoTime() < deadline);
        fail("Repeat start never reached the attempt row held by the first save");
    }

    private void verifyPublicationGuard(Client teacher, String exam, String examPath) throws Exception {
        String publishPath = examPath + "/publish";
        var preview = teacher.data("GET", examPath + "/preview", null);
        var shown = previewProof(1, preview);
        teacher.expect(400, "POST", publishPath, Map.of("version", 1));
        teacher.expect(400, "POST", publishPath, Map.of("version", 1, "questionVersions",
            List.of(versionRef(preview.get(1)), versionRef(preview.get(0)))));
        teacher.expect(400, "POST", publishPath, Map.of("version", 1, "questionVersions",
            List.of(Map.of("questionId", "1", "versionId", "9223372036854775808"), versionRef(preview.get(1)))));
        assertUnpublished(exam);

        questions.choice.set(choice(201, "a"));
        String expiredKey = UUID.randomUUID().toString();
        assertEquals("EXAM_QUESTION_VERSION_CHANGED",
            teacher.expect(409, "POST", publishPath, shown, expiredKey).path("code").asString());
        assertUnpublished(exam);

        questions.choice.set(null);
        assertEquals("EXAM_QUESTION_NOT_SELECTABLE",
            teacher.expect(409, "POST", publishPath, shown).path("code").asString());
        assertUnpublished(exam);

        questions.choice.set(choice(201, "a"));
        var confirmed = previewProof(1, teacher.data("GET", examPath + "/preview", null));
        String publishKey = UUID.randomUUID().toString();
        var published = teacher.expect(200, "POST", publishPath, confirmed, publishKey).path("data");
        questions.choice.set(choice(301, "b"));
        assertEquals(published, teacher.expect(200, "POST", publishPath, confirmed, publishKey).path("data"));
        teacher.expect(409, "POST", publishPath, shown, publishKey);
        teacher.expect(409, "POST", publishPath, confirmed);
    }

    private void assertUnpublished(String exam) {
        long id = Long.parseLong(exam);
        assertEquals(0L, sql.queryForObject("SELECT COUNT(*) FROM exam_recipient WHERE exam_id = ?", Long.class, id));
        assertEquals(0L, sql.queryForObject("SELECT COUNT(*) FROM exam_question WHERE exam_id = ? AND snapshot IS NOT NULL", Long.class, id));
        assertEquals(0L, sql.queryForObject("SELECT COUNT(*) FROM exam WHERE id = ? AND published_at IS NOT NULL", Long.class, id));
    }

    private Map<String, Object> previewProof(int revision, JsonNode preview) {
        var versions = new java.util.ArrayList<Map<String, String>>();
        preview.forEach(question -> versions.add(versionRef(question)));
        return Map.of("version", revision, "questionVersions", versions);
    }

    private Map<String, String> versionRef(JsonNode value) {
        return Map.of("questionId", value.path("questionId").asString(), "versionId", value.path("versionId").asString());
    }

    private Map<String, Object> draft(long course, long classId, int essayPoints, int version) {
        return Map.of("courseId", Long.toString(course), "title", "Integration exam", "classIds", List.of(Long.toString(classId)),
            "opensAt", OPENS.toString(), "endsAt", ENDS.toString(), "durationMinutes", 10, "version", version,
            "showSolutions", true, "questions", List.of(Map.of("questionId", "1", "points", 60), Map.of("questionId", "2", "points", essayPoints)));
    }

    private long account(String kind, String suffix, String role, String secret) {
        String login = kind + suffix;
        return dbId("""
            INSERT INTO app_user(login_name, student_no, display_name, password_hash, role, status, must_change_password)
            VALUES (?, ?, ?, ?, ?, 'ACTIVE', false) RETURNING id
            """, login, "STUDENT".equals(role) ? login : null, login, encoder.encode(secret), role);
    }

    private long dbId(String query, Object... args) {
        return sql.queryForObject(query, Long.class, args);
    }

    private void addStudent(long courseId, long classId, long studentId) {
        sql.update("INSERT INTO enrollment(course_id,student_id) VALUES (?,?)", courseId, studentId);
        sql.update("INSERT INTO class_member(class_id,student_id) VALUES (?,?)", classId, studentId);
    }

    private List<JsonNode> concurrent(int count, Callable<JsonNode> work) throws Exception {
        var barrier = new CyclicBarrier(count);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var tasks = java.util.stream.IntStream.range(0, count).mapToObj(i -> (Callable<JsonNode>) () -> {
                barrier.await(10, TimeUnit.SECONDS);
                return work.call();
            }).toList();
            var runs = pool.invokeAll(tasks, 45, TimeUnit.SECONDS);
            var outputs = new java.util.ArrayList<JsonNode>(count);
            for (var run : runs) outputs.add(run.get());
            return outputs;
        }
    }

    private Client session(String username, String password) throws Exception {
        var client = new Client();
        client.csrf();
        String params = "username=" + URLEncoder.encode(username, StandardCharsets.UTF_8)
            + "&password=" + URLEncoder.encode(password, StandardCharsets.UTF_8);
        var response = client.send("POST", "/auth/login", params, "application/x-www-form-urlencoded", null);
        assertEquals(200, response.statusCode(), "login");
        client.csrf();
        return client;
    }

    private final class Client {
        private final HttpClient http = HttpClient.newBuilder()
            .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL)).connectTimeout(Duration.ofSeconds(5)).build();
        private String header;
        private String token;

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

        private JsonNode expect(int code, String method, String path, Object body) throws Exception {
            return expect(code, method, path, body, UUID.randomUUID().toString());
        }

        private JsonNode expect(int code, String method, String path, Object body, String key) throws Exception {
            var result = send(method, path, body == null ? null : json.writeValueAsString(body), "application/json", key);
            assertEquals(code, result.statusCode(), () -> method + " " + path + " " + result.body());
            return json.readTree(result.body());
        }

        private JsonNode data(String method, String path, Object body) throws Exception {
            return expect(200, method, path, body).path("data");
        }
    }

    @TestConfiguration
    static class Fixtures {
        @Bean @Primary MutableClock integrationClock() { return new MutableClock(); }
        @Bean FixtureBank fixtureBank() { return new FixtureBank(); }
    }

    static final class MutableClock extends Clock {
        private final AtomicReference<Instant> time = new AtomicReference<>(OPENS.minusSeconds(60));

        void set(Instant instant) { time.set(instant); }
        @Override public Instant instant() { return time.get(); }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) {
            if (ZoneOffset.UTC.equals(zone)) return this;
            throw new IllegalArgumentException("This fixture uses UTC");
        }
    }

    private static ExamQuestionSource.Snapshot choice(long versionId, String correct) {
        return new ExamQuestionSource.Snapshot(1, versionId, SINGLE_CHOICE, "Choice",
            List.of(new ExamQuestionSource.Option("a", "First"), new ExamQuestionSource.Option("b", "Second")),
            new ExamQuestionSource.Answer(List.of(correct), null, null), PRIVATE_SOLUTION);
    }

    static final class FixtureBank implements ExamQuestionSource {
        private final AtomicReference<Snapshot> choice = new AtomicReference<>(choice(101, "a"));

        @Override
        public PageResult<Candidate> search(long course, String query, int page, int size) {
            return new PageResult<>(List.of(new Candidate("1", SINGLE_CHOICE, "Choice")),
                1, page, size);
        }

        @Override
        public List<Snapshot> findCurrentVersions(long course, List<Long> ids) {
            var essay = new Snapshot(2, 102, SHORT_ANSWER, "Essay", List.of(),
                new Answer(null, null, "Reference"), PRIVATE_SOLUTION);
            return java.util.stream.Stream.of(choice.get(), essay)
                .filter(q -> q != null && ids.contains(q.questionId())).toList();
        }
    }
}
