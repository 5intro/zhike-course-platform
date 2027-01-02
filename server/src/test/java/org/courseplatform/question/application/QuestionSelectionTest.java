package org.courseplatform.question.application;

import java.util.Arrays;
import java.util.List;
import org.courseplatform.course.api.CoursePort;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.question.api.QuestionBankPort;
import org.courseplatform.question.domain.QuestionInput.Type;
import org.courseplatform.question.domain.QuestionState.Status;
import org.courseplatform.question.domain.QuestionView.Summary;
import org.courseplatform.question.infrastructure.QuestionMapper;
import org.courseplatform.question.infrastructure.QuestionMapper.Filter;
import org.courseplatform.question.infrastructure.QuestionMapper.VersionRow;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class QuestionSelectionTest {
    private final CoursePort courses = mock(CoursePort.class);
    private final QuestionMapper mapper = mock(QuestionMapper.class);
    private final QuestionBankPort selection = new QuestionSelection(courses, mapper, new ObjectMapper());

    @Test void teacherGatePrecedesCatalogAndSnapshots() {
        when(courses.requireTeacher(7, false)).thenThrow(ApiException.missing());
        assertEquals(404, assertThrows(ApiException.class, () -> selection.search(7, "", 1, 20)).status);
        assertEquals(404, assertThrows(ApiException.class, () -> selection.findCurrentVersions(7, List.of())).status);
        verifyNoInteractions(mapper);
    }

    @Test void candidateSearchSharesFilterAndExposesNoAnswer() {
        var filter = new Filter(7, null, null, Status.AVAILABLE, "%_");
        when(mapper.list(filter, 2, 2)).thenReturn(List.of(new Summary("91", "MULTI_CHOICE",
                "EASY", "待选", 1, Status.AVAILABLE)));
        when(mapper.count(filter)).thenReturn(3L);

        var result = selection.search(7, "  %_ ", 2, 2);
        assertEquals(3, result.total());
        assertEquals(List.of(new QuestionBankPort.Candidate("91", QuestionBankPort.Type.MULTIPLE_CHOICE, "待选")),
                result.items());
        assertEquals(400, assertThrows(ApiException.class, () -> selection.search(7, "\0", 1, 2)).status);
        verify(mapper).list(filter, 2, 2);
        verify(mapper).count(filter);
        verifyNoMoreInteractions(mapper);
    }

    @Test void readsVersionPrimaryKeysAndPreservesTypedAnswers() {
        when(mapper.currentAvailableVersions(eq(7L), anyList())).thenReturn(List.of(
                new VersionRow(1, 101, Type.SINGLE_CHOICE, "单选", "", choice("x")),
                new VersionRow(2, 109, Type.MULTI_CHOICE, "多选", "", choice("z")),
                new VersionRow(3, 104, Type.TRUE_FALSE, "判断", "", "{\"answer\":false}"),
                new VersionRow(4, 110, Type.SHORT_ANSWER, "简答", "示例", "{\"answer\":\"参考\"}")));

        var result = selection.findCurrentVersions(7L, List.of(1L, 2L, 3L, 4L, 5L));
        assertEquals(List.of(101L, 109L, 104L, 110L),
                result.stream().map(QuestionBankPort.Snapshot::versionId).toList());
        assertEquals(QuestionBankPort.Type.SINGLE_CHOICE, result.get(0).type());
        assertEquals(QuestionBankPort.Type.MULTIPLE_CHOICE, result.get(1).type());
        assertEquals(List.of(new QuestionBankPort.Option("x", "甲"), new QuestionBankPort.Option("z", "乙")),
                result.get(1).options());
        assertEquals(new QuestionBankPort.Answer(List.of("z"), null, null), result.get(1).answerKey());
        assertEquals(new QuestionBankPort.Answer(null, false, null), result.get(2).answerKey());
        assertEquals(List.of(), result.get(2).options());
        assertEquals("", result.get(2).explanation());
        assertEquals(new QuestionBankPort.Answer(null, null, "参考"), result.get(3).answerKey());
        verify(mapper).currentAvailableVersions(eq(7L), argThat(ids -> ids.containsAll(List.of(1L, 2L, 3L, 4L, 5L))));
    }

    @Test void validatesBatchBeforeReadingAndRedactsMalformedData() {
        assertEquals(List.of(), selection.findCurrentVersions(7, List.of()));
        assertEquals(400, assertThrows(ApiException.class,
                () -> selection.findCurrentVersions(7, List.of(1L, 1L))).status);
        assertEquals(400, assertThrows(ApiException.class,
                () -> selection.findCurrentVersions(7, Arrays.asList(1L, null))).status);
        verifyNoInteractions(mapper);

        when(mapper.currentAvailableVersions(7L, List.of(1L))).thenReturn(List.of(
                new VersionRow(1, 101, Type.TRUE_FALSE, "判断", "", "{\"answer\":\"private-answer\"}")));
        var conflict = assertThrows(ApiException.class, () -> selection.findCurrentVersions(7, List.of(1L)));
        assertEquals(409, conflict.status);
        assertFalse(conflict.getMessage().contains("private-answer"));
    }

    private static String choice(String id) {
        return """
                {"options":[{"id":"x","text":"甲"},{"id":"z","text":"乙"}],"answer":["%s"]}
                """.formatted(id);
    }
}
