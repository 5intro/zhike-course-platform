package org.courseplatform.experiment.application;

import org.courseplatform.experiment.application.ExperimentModels.*;
import org.courseplatform.bootstrap.CoursePlatformApplication;
import org.courseplatform.experiment.api.ExperimentKnowledgePort.Point;
import org.courseplatform.experiment.infrastructure.ExperimentMapper;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import static org.courseplatform.experiment.application.ExperimentModels.Kind.*;
import static org.courseplatform.experiment.application.ExperimentModels.Visibility.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;

/** Uses a fresh disposable PostgreSQL database through the normal Flyway path. */
@SpringBootTest(classes = CoursePlatformApplication.class,
        properties = {"app.bootstrap.enabled=false", "app.lab.runner-enabled=false"})
@EnabledIfEnvironmentVariable(named = "LAB_POSTGRES_TEST", matches = "true")
class LabPostgresTest {
    @Autowired ExperimentService experiments;
    @Autowired ExperimentMapper mapper;
    @Autowired LabSubmissionService submissions;
    @Autowired LabQueueTransactions queue;
    @Autowired JdbcTemplate db;

    @MockitoBean RunnerPort runner;

    @Test
    void freezesRosterAndCasesAndFencesConcurrentSubmissionAndLease() throws Exception {
        long teacher = user("TEACHER");
        long student = user("STUDENT");
        long outsider = user("STUDENT");
        String unique = UUID.randomUUID().toString();
        long course = id("INSERT INTO course(code,term,title,status) VALUES (?,'TEST','评测测试','OPEN') RETURNING id", unique);
        db.update("INSERT INTO course_teacher(course_id,teacher_id) VALUES(?,?)", course, teacher);
        long cls = id("INSERT INTO teaching_class(name,grade,major,head_teacher_id,founded_on) " +
                "VALUES('评测班','TEST','CS',?,CURRENT_DATE) RETURNING id", teacher);
        db.update("INSERT INTO course_class(course_id,class_id) VALUES (?,?)", course, cls);
        db.update("INSERT INTO class_member(class_id,student_id) VALUES (?,?)", cls, student);
        db.update("INSERT INTO enrollment(course_id,student_id) VALUES (?,?),(?,?)", course, student, course, outsider);

        var now = OffsetDateTime.now();
        var form = new Edit("" + course, "加法", "完成程序", "整数", "结果", now.minusMinutes(1), now.plusHours(1),
                500, 32, List.of("" + cls), List.of(),
                List.of(new CaseInput("public", "sum", PUBLIC), new CaseInput("hidden", "secret", HIDDEN)), null);
        var point = verifyKnowledgeScope(teacher, student, course, form);
        var boundForm = withKnowledge(form, List.of(Long.toString(point)));
        var draft = as(teacher, "TEACHER", () -> experiments.create(boundForm, "create"));
        long experiment = Long.parseLong(draft.id());
        db.update("UPDATE enrollment SET active=false WHERE course_id=? AND student_id=?", course, student);
        assertEquals(409, assertThrows(ApiException.class, () -> as(teacher, "TEACHER", () ->
                experiments.publish(experiment, new Publish(draft.version()), "publish"))).status);
        assertNull(db.queryForObject("SELECT published_version_id FROM experiment WHERE id=?", Long.class, experiment));
        db.update("UPDATE enrollment SET active=true WHERE course_id=? AND student_id=?", course, student);
        db.update("UPDATE knowledge_node SET status='INACTIVE' WHERE id=?", point);
        assertEquals("INVALID_INPUT", assertThrows(ApiException.class, () -> as(teacher, "TEACHER", () ->
                experiments.publish(experiment, new Publish(draft.version()), "publish"))).code);
        db.update("UPDATE knowledge_node SET status='ACTIVE' WHERE id=?", point);
        var published = as(teacher, "TEACHER", () -> experiments.publish(experiment, new Publish(draft.version()), "publish"));
        assertEquals(boundForm.knowledgePointIds(), published.knowledgePointIds());
        var publicDetail = as(student, "STUDENT", () -> experiments.detail(experiment));
        assertEquals(List.of(PUBLIC), publicDetail.cases().stream().map(CaseView::visibility).toList());
        db.update("INSERT INTO class_member(class_id,student_id) VALUES (?,?)", cls, outsider);
        assertEquals(404, assertThrows(ApiException.class,
                () -> as(outsider, "STUDENT", () -> experiments.detail(experiment))).status);

        var edit = new Edit(form.courseId(), "加法修订", form.description(), form.inputDescription(), form.outputDescription(),
                form.opensAt(), form.closesAt(), form.timeLimitMs(), form.memoryLimitMiB(), form.classIds(),
                boundForm.knowledgePointIds(), List.of(new CaseInput("next", "next", HIDDEN)), published.version());
        var revised = as(teacher, "TEACHER", () -> experiments.update(experiment, edit));
        assertTrue(revised.hasDraft());
        assertNotEquals(published.experimentVersionId(), revised.experimentVersionId());
        assertEquals(published.experimentVersionId(), as(student, "STUDENT",
                () -> experiments.detail(experiment)).experimentVersionId());

        var send = new Send(published.experimentVersionId(), "c", "int main(void) { return 0; }");
        assertEquals(503, assertThrows(ApiException.class,
                () -> as(student, "STUDENT", () -> submissions.submit(experiment, FORMAL, send, "ready"))).status);
        when(runner.configured()).thenReturn(true);

        var submitted = as(student, "STUDENT", () -> submissions.submit(experiment, FORMAL, send, "same"));
        assertEquals(submitted.id(), as(student, "STUDENT", () ->
                submissions.submit(experiment, FORMAL, send, "same")).id());
        assertEquals(429, assertThrows(ApiException.class,
                () -> as(student, "STUDENT", () -> submissions.submit(experiment, SAMPLE, send, "another"))).status);
        assertEquals(404, assertThrows(ApiException.class, () -> as(outsider, "STUDENT", () ->
                submissions.detail(Long.parseLong(submitted.id())))).status);

        var barrier = new CountDownLatch(1);
        LabQueueTransactions.Lease lease;
        try (var threads = Executors.newFixedThreadPool(2)) {
            var first = threads.submit(() -> { barrier.await(); return queue.claim(true); });
            var second = threads.submit(() -> { barrier.await(); return queue.claim(true); });
            barrier.countDown();
            var a = first.get(5, TimeUnit.SECONDS);
            var b = second.get(5, TimeUnit.SECONDS);
            assertTrue((a == null) ^ (b == null));
            lease = a == null ? b : a;
        }

        queue.failed(lease, true);
        db.update("UPDATE lab_submission SET next_poll_at=now()-interval '1 second' WHERE id=?", lease.job().id());
        var replacementLease = queue.claim(false);
        assertNotNull(replacementLease);
        assertEquals(2, replacementLease.job().attemptGeneration());

        var expected = mapper.cases(Long.parseLong(send.experimentVersionId()), false, HIDDEN);
        assertEquals("hidden", expected.getFirst().stdin());
        var fact = new RunnerPort.CaseFact("" + expected.getFirst().id(), RunnerPort.Outcome.OK,
                "secret\n", "hidden input", 8, 96);
        var judgement = LabJudge.grade(FORMAL, expected,
                new RunnerPort.Result(RunnerPort.JobStatus.COMPLETED, null, null, List.of(fact)));
        queue.completed(lease, judgement);
        assertEquals(Status.COMPILING, as(student, "STUDENT", () -> submissions.detail(lease.job().id())).status());

        queue.completed(replacementLease, judgement);
        var result = as(student, "STUDENT", () -> submissions.detail(lease.job().id()));
        assertEquals(new BigDecimal("100.00"), result.score());
        assertNull(result.caseResults().getFirst().stdout());
        assertNull(result.caseResults().getFirst().stderr());
        assertEquals(new BigDecimal("100.00"), as(teacher, "TEACHER", () ->
                submissions.grades(experiment, 1, 20)).items().getFirst().highestScore());

        var secondPublication = as(teacher, "TEACHER", () ->
                experiments.publish(experiment, new Publish(revised.version()), "publish-revised"));
        verifyFrozenGradingBasis(teacher, student, submitted, secondPublication);
    }

    private void verifyFrozenGradingBasis(long teacher, long student, Submission original, Detail current) {
        long id = Long.parseLong(original.id());
        var version = as(teacher, "TEACHER", () -> submissions.frozenVersion(id));
        assertEquals(original.id(), version.submissionId());
        assertEquals(original.experimentVersionId(), version.experimentVersionId());
        assertEquals(1, version.versionNo());
        assertEquals("加法", version.title());
        assertEquals("c", version.language());
        assertEquals("EXACT_LF_V1", version.comparatorVersion());
        assertEquals(List.of(HIDDEN), version.cases().stream().map(FrozenCase::visibility).toList());
        assertEquals("hidden", version.cases().getFirst().stdin());
        assertEquals("secret", version.cases().getFirst().expectedOutput());
        assertEquals(2, version.cases().getFirst().caseNumber());

        assertEquals(401, assertThrows(ApiException.class, () -> submissions.frozenVersion(id)).status);
        assertEquals(403, assertThrows(ApiException.class,
                () -> as(student, "STUDENT", () -> submissions.frozenVersion(id))).status);
        long otherTeacher = user("TEACHER");
        assertEquals(404, assertThrows(ApiException.class,
                () -> as(otherTeacher, "TEACHER", () -> submissions.frozenVersion(id))).status);
        assertEquals(404, assertThrows(ApiException.class,
                () -> as(teacher, "TEACHER", () -> submissions.frozenVersion(Long.MAX_VALUE))).status);

        var rejudged = as(teacher, "TEACHER", () -> submissions.rejudge(id,
                new Rejudge(current.experimentVersionId(), "按已发布测试集修订重评"), "rejudge"));
        assertEquals(original.id(), rejudged.rejudgedFromId());
        var rejudgeVersion = as(teacher, "TEACHER", () -> submissions.frozenVersion(Long.parseLong(rejudged.id())));
        assertEquals(2, rejudgeVersion.versionNo());
        assertEquals(current.experimentVersionId(), rejudgeVersion.experimentVersionId());
        assertEquals("next", rejudgeVersion.cases().getFirst().expectedOutput());

        var claim = queue.claim(true);
        assertNotNull(claim);
        assertEquals(rejudged.id(), Long.toString(claim.job().id()));
        var expected = mapper.cases(Long.parseLong(rejudgeVersion.experimentVersionId()), false, HIDDEN);
        var fact = new RunnerPort.CaseFact(Long.toString(expected.getFirst().id()), RunnerPort.Outcome.OK,
                "secret\n", "", 8, 96);
        queue.completed(claim, LabJudge.grade(FORMAL, expected,
                new RunnerPort.Result(RunnerPort.JobStatus.COMPLETED, null, null, List.of(fact))));
        assertEquals(new BigDecimal("0.00"), as(teacher, "TEACHER", () ->
                submissions.detail(Long.parseLong(rejudged.id()))).score());
        assertEquals(new BigDecimal("100.00"), as(teacher, "TEACHER", () -> submissions.detail(id)).score());
        assertEquals(version, as(teacher, "TEACHER", () -> submissions.frozenVersion(id)));
    }

    private long verifyKnowledgeScope(long teacher, long student, long course, Edit form) {
        long foreignCourse = id("INSERT INTO course(code,term,title) VALUES (?,'TEST','其他课') RETURNING id",
                UUID.randomUUID().toString());
        long active = knowledgeNode(course, "ACTIVE");
        long inactive = knowledgeNode(course, "INACTIVE");
        long foreign = knowledgeNode(foreignCourse, "ACTIVE");
        assertEquals(List.of(new Point(Long.toString(active), "测试知识点")),
                as(teacher, "TEACHER", () -> experiments.knowledgePoints(course)));
        assertEquals(403, assertThrows(ApiException.class,
                () -> as(student, "STUDENT", () -> experiments.knowledgePoints(course))).status);
        assertEquals(404, assertThrows(ApiException.class,
                () -> as(teacher, "TEACHER", () -> experiments.knowledgePoints(foreignCourse))).status);
        for (long invalid : List.of(inactive, foreign)) {
            var invalidForm = withKnowledge(form, List.of(Long.toString(invalid)));
            var create = assertThrows(ApiException.class,
                    () -> as(teacher, "TEACHER", () -> experiments.create(invalidForm, "invalid-knowledge")));
            assertEquals("INVALID_INPUT", create.code);
        }
        assertEquals(0L, db.queryForObject("SELECT COUNT(*) FROM experiment WHERE course_id=?", Long.class, course));
        return active;
    }

    private long knowledgeNode(long course, String status) {
        long chapter = id("INSERT INTO chapter(course_id,name,sort_order) VALUES (?,'章节',0) RETURNING id", course);
        return id("INSERT INTO knowledge_node(course_id,chapter_id,name,status) VALUES (?,?,'测试知识点',?) RETURNING id",
                course, chapter, status);
    }

    private static Edit withKnowledge(Edit form, List<String> points) {
        return new Edit(form.courseId(), form.title(), form.description(), form.inputDescription(),
                form.outputDescription(), form.opensAt(), form.closesAt(), form.timeLimitMs(), form.memoryLimitMiB(),
                form.classIds(), points, form.cases(), form.version());
    }

    private long user(String role) {
        String key = UUID.randomUUID().toString();
        return id("INSERT INTO app_user(login_name,student_no,display_name,password_hash,role,status,must_change_password) " +
                        "VALUES(?,?,?,'test-only',?,'ACTIVE',false) RETURNING id", key,
                "STUDENT".equals(role) ? key : null, role, role);
    }

    private long id(String sql, Object... args) {
        Long value = db.queryForObject(sql, Long.class, args);
        return java.util.Objects.requireNonNull(value);
    }

    private static <T> T as(long id, String role, Supplier<T> action) {
        record Actor(long id, String role) implements CurrentUser.Principal {}
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(new Actor(id, role), null, List.of()));
        SecurityContextHolder.setContext(context);
        try {
            return action.get();
        } finally {
            SecurityContextHolder.clearContext();
        }
    }
}
