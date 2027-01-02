package org.courseplatform.exam;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Connection;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.courseplatform.bootstrap.CoursePlatformApplication;
import org.courseplatform.exam.ExamCourseFixture.Classroom;
import org.courseplatform.exam.ExamPostgresHttpTest.MutableClock;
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

@SpringBootTest(classes = {CoursePlatformApplication.class, ExamQuestionBankPostgresHttpTest.ControlledClock.class},
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.bootstrap.enabled=false",
        "spring.datasource.url=${EXAM_TEST_DB_URL}",
        "spring.datasource.username=${EXAM_TEST_DB_USER:postgres}",
        "spring.datasource.password=${EXAM_TEST_DB_PASSWORD:}",
        "app.exam.sweep-delay-ms=3600000"
    })
@EnabledIfEnvironmentVariable(named = "EXAM_REAL_BANK_TEST", matches = "true")
class ExamQuestionBankPostgresHttpTest {
    private static final Instant OPENS = Instant.parse("2027-01-05T06:00:00Z");
    private static final Instant ENDS = OPENS.plusSeconds(600);
    private static final String SOLUTION = "frozen-explanation-v2";
    private static final String REFERENCE = "private short-answer reference";
    private static final List<Map<String, String>> OPTIONS = List.of(
        Map.of("id", "A", "text", "First"), Map.of("id", "B", "text", "Second"));

    @LocalServerPort int port;
    @Autowired JdbcTemplate sql;
    @Autowired DataSource dataSource;
    @Autowired ObjectMapper json;
    @Autowired PasswordEncoder encoder;
    @Autowired MutableClock clock;

    @Test
    void catalogAndPublicationUseTheRealBankAndKeepFrozenGrades() throws Exception {
        var courses = courses();
        var fixture = courses.classInOpenCourse();
        var teacher = fixture.teacher();
        var student = fixture.student();
        String course = fixture.course();
        String search = "/exams/question-bank?courseId=" + course;

        String choice = createQuestion(teacher, course, "SINGLE_CHOICE", "Choice v1", List.of("A"), "");
        String multiple = createQuestion(teacher, course, "MULTI_CHOICE", "Contains 50% literal", List.of("B"), "");
        String judgment = createQuestion(teacher, course, "TRUE_FALSE", "Judgment", false, "");
        String essay = createQuestion(teacher, course, "SHORT_ANSWER", "Short answer", REFERENCE, "");
        String disabled = createQuestion(teacher, course, "TRUE_FALSE", "Disabled question", false, "");
        String draft = createQuestion(teacher, course, "TRUE_FALSE", "Draft question", false, "");
        assertEquals(0, teacher.data("GET", search, null).path("total").asInt());

        var outsiderAccount = courses.account("foreign", "TEACHER");
        var outsider = courses.session(outsiderAccount);
        String otherCourse = courses.openCourse(outsiderAccount, "D/E other course");
        String foreign = createQuestion(outsider, otherCourse, "TRUE_FALSE", "Foreign course", false, "");
        changeStatus(outsider, otherCourse, foreign, 1, "DRAFT", "AVAILABLE");
        assertEquals("NOT_FOUND", outsider.expect(404, "GET", search, null).path("code").asString());
        assertEquals("FORBIDDEN", student.expect(403, "GET", search, null).path("code").asString());
        new ExamHttpClient(port, json).expect(401, "GET", search, null);

        for (String id : List.of(choice, multiple, judgment, essay, disabled)) {
            changeStatus(teacher, course, id, 1, "DRAFT", "AVAILABLE");
        }
        changeStatus(teacher, course, disabled, 1, "AVAILABLE", "DISABLED");
        verifyCatalog(teacher, search, choice, multiple, judgment, essay);
        assertUnselectableSheet(fixture, List.of(choice, foreign));
        assertUnselectableSheet(fixture, List.of(choice, disabled));
        assertUnselectableSheet(fixture, List.of(choice, draft));
        assertUnselectableSheet(fixture, List.of(choice, Long.toString(Long.MAX_VALUE)));

        String exam = createExam(fixture, List.of(choice, multiple, judgment, essay));
        String path = "/exams/" + exam;
        String publish = path + "/publish";
        var first = teacher.data("GET", path + "/preview", null);
        verifyPreview(first, List.of(choice, multiple, judgment, essay));
        String previousVersion = first.get(0).path("versionId").asString();

        editChoice(teacher, course, choice, 1, "Choice v2", List.of("B"), SOLUTION);
        String conflict = teacher.expect(409, "POST", publish, proof(first)).path("code").asString();
        assertEquals("EXAM_QUESTION_VERSION_CHANGED", conflict);
        assertUnpublished(exam);
        student.expect(404, "GET", path, null);

        var confirmed = teacher.data("GET", path + "/preview", null);
        String frozenVersion = confirmed.get(0).path("versionId").asString();
        assertNotEquals(previousVersion, frozenVersion);
        assertEquals(versionId(choice, 1), previousVersion);
        assertEquals(versionId(choice, 2), frozenVersion);
        changeStatus(teacher, course, choice, 2, "AVAILABLE", "DISABLED");
        String unavailable = teacher.expect(409, "POST", publish, proof(confirmed)).path("code").asString();
        assertEquals("EXAM_QUESTION_NOT_SELECTABLE", unavailable);
        assertUnpublished(exam);
        changeStatus(teacher, course, choice, 2, "DISABLED", "AVAILABLE");

        String key = UUID.randomUUID().toString();
        var published = teacher.expect(200, "POST", publish, proof(confirmed), key).path("data");
        assertEquals("PUBLISHED", published.path("exam").path("status").asString());
        assertEquals(confirmed, teacher.data("GET", path + "/preview", null));
        assertEquals(4L, count("SELECT COUNT(*) FROM exam_question WHERE exam_id = ? AND snapshot IS NOT NULL", exam));
        assertEquals(1L, count("SELECT COUNT(*) FROM exam_recipient WHERE exam_id = ?", exam));

        editChoice(teacher, course, choice, 2, "Choice v3", List.of("A"), "new answer rationale");
        changeStatus(teacher, course, choice, 3, "AVAILABLE", "DISABLED");
        assertEquals(published, teacher.expect(200, "POST", publish, proof(confirmed), key).path("data"));
        assertEquals(confirmed, teacher.data("GET", path + "/preview", null));
        verifyFrozenGrading(fixture, path, frozenVersion);
    }

    @Test
    void questionEditAndPublicationSerializeInBothOrders() throws Exception {
        var courses = courses();
        var fixture = courses.classInOpenCourse();
        var teacher = fixture.teacher();
        var secondSession = courses.session(fixture.teacherAccount());
        String course = fixture.course();
        String question = createQuestion(teacher, course, "SINGLE_CHOICE", "Before concurrent edit", List.of("A"), "");
        changeStatus(teacher, course, question, 1, "DRAFT", "AVAILABLE");
        String exam = createExam(fixture, List.of(question));
        String path = "/exams/" + exam;
        var first = teacher.data("GET", path + "/preview", null);
        assertOrdered(
            "SELECT id FROM question WHERE id = ? FOR UPDATE", question,
            () -> { editChoice(teacher, course, question, 1, "After first edit", List.of("B"), ""); return null; },
            () -> {
                var conflict = secondSession.expect(409, "POST", path + "/publish", proof(first));
                assertEquals("EXAM_QUESTION_VERSION_CHANGED", conflict.path("code").asString());
                return null;
            });
        assertUnpublished(exam);

        var second = teacher.data("GET", path + "/preview", null);
        assertOrdered(
            "SELECT id FROM exam WHERE id = ? FOR UPDATE", exam,
            () -> {
                var published = teacher.data("POST", path + "/publish", proof(second));
                assertEquals("PUBLISHED", published.path("exam").path("status").asString());
                return null;
            },
            () -> { editChoice(secondSession, course, question, 2, "After publication", List.of("A"), ""); return null; });
        assertEquals(second, teacher.data("GET", path + "/preview", null));
        assertEquals(versionId(question, 3), sql.queryForObject("""
            SELECT v.id::text
            FROM question q JOIN question_version v ON v.question_id = q.id AND v.version_no = q.current_version
            WHERE q.id = ?
            """, String.class, Long.valueOf(question)));
        assertEquals(1L, count("SELECT COUNT(*) FROM exam_recipient WHERE exam_id = ?", exam));
    }

    private void assertOrdered(String downstreamLock, String id, Callable<?> first, Callable<?> second) throws Exception {
        try (var executor = Executors.newVirtualThreadPerTaskExecutor(); var blocker = dataSource.getConnection()) {
            blocker.setAutoCommit(false);
            try {
                int blockerPid = lockDownstreamRow(blocker, downstreamLock, id);
                var firstRequest = executor.submit(first);
                int firstPid = ExamPostgresLockProbe.waiterBlockedBy(sql, blockerPid);
                var secondRequest = executor.submit(second);
                // One request is stopped at its own row. The other must wait on the common course lock it owns.
                ExamPostgresLockProbe.waiterBlockedBy(sql, firstPid);
                blocker.commit();
                firstRequest.get(10, TimeUnit.SECONDS);
                secondRequest.get(10, TimeUnit.SECONDS);
            } finally {
                blocker.rollback();
            }
        }
    }

    private int lockDownstreamRow(Connection blocker, String lock, String id) throws Exception {
        try (var statement = blocker.prepareStatement(lock)) {
            statement.setLong(1, Long.parseLong(id));
            try (var rows = statement.executeQuery()) { assertTrue(rows.next()); }
        }
        return ExamPostgresLockProbe.backendPid(blocker);
    }

    private void verifyCatalog(ExamHttpClient teacher, String search, String choice, String multiple,
                               String judgment, String essay) throws Exception {
        var top = teacher.data("GET", search + "&page=1&pageSize=2", null);
        var next = teacher.data("GET", search + "&page=2&pageSize=2", null);
        assertEquals(4, top.path("total").asInt());
        assertEquals(4, next.path("total").asInt());
        assertEquals(2, top.path("items").size());
        assertEquals(2, next.path("items").size());
        assertEquals(essay, top.path("items").get(0).path("id").asString());
        assertEquals(judgment, top.path("items").get(1).path("id").asString());
        assertEquals(multiple, next.path("items").get(0).path("id").asString());
        assertEquals(choice, next.path("items").get(1).path("id").asString());
        assertEquals("MULTIPLE_CHOICE", next.path("items").get(0).path("type").asString());
        for (var page : List.of(top, next)) {
            for (var item : page.path("items")) {
                assertFalse(item.has("answerKey"));
                assertFalse(item.has("explanation"));
                assertFalse(item.has("versionId"));
            }
        }
        var literal = teacher.data("GET", search + "&q=CONTAINS%2050%25", null);
        assertEquals(1, literal.path("total").asInt());
        assertEquals(multiple, literal.path("items").get(0).path("id").asString());
        assertEquals(0, teacher.data("GET", search + "&q=50_", null).path("total").asInt());
    }

    private void verifyPreview(JsonNode preview, List<String> questions) {
        assertEquals(4, preview.size());
        var types = List.of("SINGLE_CHOICE", "MULTIPLE_CHOICE", "TRUE_FALSE", "SHORT_ANSWER");
        for (int index = 0; index < questions.size(); index++) {
            var question = preview.get(index);
            assertEquals(types.get(index), question.path("type").asString());
            assertEquals(questions.get(index), question.path("questionId").asString());
            assertEquals(versionId(questions.get(index), 1), question.path("versionId").asString());
            assertEquals("", question.path("explanation").asString());
        }
        assertEquals("B", preview.get(1).path("answerKey").path("selectedOptionIds").get(0).asString());
        assertEquals(0, preview.get(2).path("options").size());
        assertTrue(preview.get(2).path("answerKey").path("booleanValue").isBoolean());
        assertFalse(preview.get(2).path("answerKey").path("booleanValue").asBoolean());
        assertEquals(0, preview.get(3).path("options").size());
        assertEquals(REFERENCE, preview.get(3).path("answerKey").path("text").asString());
    }

    private void verifyFrozenGrading(Classroom fixture, String examPath, String frozenVersion) throws Exception {
        var student = fixture.student();
        assertEquals("FORBIDDEN", student.expect(403, "GET", examPath + "/preview", null).path("code").asString());
        student.expect(409, "GET", examPath + "/results/me", null);
        clock.set(OPENS.plusSeconds(1));
        var started = student.data("POST", examPath + "/attempts", null);
        var sheet = started.path("questions");
        assertEquals("Choice v2", sheet.get(0).path("stem").asString());
        assertFalse(sheet.get(0).has("answerKey"));
        assertFalse(started.toString().contains(REFERENCE));
        assertFalse(started.toString().contains(SOLUTION));

        String attempt = started.path("id").asString();
        String attemptPath = "/exam-attempts/" + attempt;
        List<Map<String, Object>> answers = List.of(
            Map.of("selectedOptionIds", List.of("B")), Map.of("selectedOptionIds", List.of("B")),
            Map.of("booleanValue", false), Map.of("text", "graded short response"));
        for (int index = 0; index < answers.size(); index++) {
            student.data("PUT", attemptPath + "/answers/" + sheet.get(index).path("id").asString(),
                Map.of("version", 0, "answer", answers.get(index)));
        }
        student.data("POST", attemptPath + "/submit", null);
        var grading = fixture.teacher().data("GET", examPath + "/attempts/" + attempt, null);
        for (int index = 0; index < 3; index++) {
            assertEquals(25, grading.path("questions").get(index).path("score").asInt());
        }
        assertTrue(grading.path("questions").get(3).path("score").isNull());
        fixture.teacher().data("PUT", examPath + "/attempts/" + attempt + "/grades/" + sheet.get(3).path("id").asString(),
            Map.of("score", 20, "reason", "reviewed"));
        student.expect(409, "GET", examPath + "/results/me", null);

        clock.set(ENDS);
        fixture.teacher().data("POST", examPath + "/results/publish", null);
        var result = student.data("GET", examPath + "/results/me", null);
        assertEquals(95, result.path("totalScore").asInt());
        var gradedChoice = result.path("questions").get(0).path("question");
        assertEquals(frozenVersion, gradedChoice.path("versionId").asString());
        assertEquals("Choice v2", gradedChoice.path("stem").asString());
        assertEquals(SOLUTION, gradedChoice.path("explanation").asString());
        assertEquals("B", gradedChoice.path("answerKey").path("selectedOptionIds").get(0).asString());
    }

    private void assertUnselectableSheet(Classroom fixture, List<String> questions) throws Exception {
        String exam = createExam(fixture, questions);
        var error = fixture.teacher().expect(409, "GET", "/exams/" + exam + "/preview", null);
        assertEquals("EXAM_QUESTION_NOT_SELECTABLE", error.path("code").asString());
        assertUnpublished(exam);
    }

    private void assertUnpublished(String exam) {
        assertEquals(0L, count("SELECT COUNT(*) FROM exam_question WHERE exam_id = ? AND snapshot IS NOT NULL", exam));
        assertEquals(0L, count("SELECT COUNT(*) FROM exam_recipient WHERE exam_id = ?", exam));
        assertEquals(0L, count("SELECT COUNT(*) FROM exam WHERE id = ? AND published_at IS NOT NULL", exam));
    }

    private long count(String query, String id) {
        return sql.queryForObject(query, Long.class, Long.valueOf(id));
    }

    private String versionId(String questionId, int version) {
        return Long.toString(sql.queryForObject(
            "SELECT id FROM question_version WHERE question_id = ? AND version_no = ?",
            Long.class, Long.valueOf(questionId), version));
    }

    private Map<String, Object> proof(JsonNode questions) {
        var versions = new ArrayList<Map<String, String>>();
        for (var question : questions) {
            versions.add(Map.of("questionId", question.path("questionId").asString(),
                "versionId", question.path("versionId").asString()));
        }
        return Map.of("version", 0, "questionVersions", versions);
    }

    private String createExam(Classroom fixture, List<String> questions) throws Exception {
        var picks = questions.stream().map(id -> Map.of("questionId", id, "points", 100 / questions.size())).toList();
        var draft = fixture.teacher().data("POST", "/exams", Map.of(
            "courseId", fixture.course(), "title", "Question bank integration", "classIds", List.of(fixture.classId()),
            "opensAt", OPENS.toString(), "endsAt", ENDS.toString(), "durationMinutes", 10,
            "showSolutions", true, "version", 0, "questions", picks));
        return draft.path("exam").path("id").asString();
    }

    private String createQuestion(ExamHttpClient teacher, String course, String type, String stem,
                                  Object answer, String explanation) throws Exception {
        var question = teacher.data("POST", "/questions", questionInput(course, type, stem, answer, explanation));
        assertEquals("DRAFT", question.path("status").asString());
        assertEquals(1, question.path("version").asInt());
        return question.path("id").asString();
    }

    private void editChoice(ExamHttpClient teacher, String course, String id, int expectedVersion, String stem,
                            List<String> answer, String explanation) throws Exception {
        var body = questionInput(course, "SINGLE_CHOICE", stem, answer, explanation);
        body.put("expectedVersion", expectedVersion);
        body.put("expectedStatus", "AVAILABLE");
        var result = teacher.data("PATCH", "/questions/" + id, body);
        assertEquals(expectedVersion + 1, result.path("version").asInt());
        assertEquals("AVAILABLE", result.path("status").asString());
    }

    private Map<String, Object> questionInput(String course, String type, String stem, Object answer, String explanation) {
        var input = new HashMap<String, Object>(Map.of("courseId", course, "typeCode", type, "difficulty", "MEDIUM",
            "stem", stem, "explanation", explanation, "answer", answer));
        if (type.endsWith("_CHOICE")) input.put("options", OPTIONS);
        return input;
    }

    private void changeStatus(ExamHttpClient teacher, String course, String question, int version,
                              String expected, String target) throws Exception {
        var response = teacher.data("PATCH", "/questions/" + question + "/status", Map.of(
            "courseId", course, "expectedVersion", version, "expectedStatus", expected, "status", target));
        assertEquals(target, response.path("status").asString());
        assertEquals(version, response.path("version").asInt());
    }

    private ExamCourseFixture courses() {
        clock.set(OPENS.minusSeconds(60));
        return new ExamCourseFixture(sql, encoder, port, json);
    }

    @TestConfiguration
    static class ControlledClock {
        @Bean @Primary MutableClock mutableClock() { return new MutableClock(); }
    }
}
