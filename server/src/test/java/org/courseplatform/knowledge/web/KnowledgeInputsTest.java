package org.courseplatform.knowledge.web;

import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validation;
import org.courseplatform.knowledge.application.KnowledgeService;
import org.courseplatform.platform.web.ApiException;
import org.junit.jupiter.api.Test;

import java.util.Set;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

class KnowledgeInputsTest {
    @Test
    void validatesChapterAndNodeFields() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            var chapter = new KnowledgeInputs.Chapter("7", "  ", -1, null);
            var node = new KnowledgeInputs.Node("0", "5", "", "x".repeat(2001), "0", 1);

            assertEquals(Set.of("name", "sortOrder"), fields(validator.validate(chapter)));
            assertEquals(Set.of("courseId", "name", "description", "status"), fields(validator.validate(node)));
        }
    }

    @Test
    void rejectsMissingEditVersionAndOutOfRangeIdBeforeCallingService() {
        var service = mock(KnowledgeService.class);
        var controller = new KnowledgeController(service);
        var withoutVersion = new KnowledgeInputs.Node("7", "5", "知识点", "", "ACTIVE", null);
        var overflow = new KnowledgeInputs.Edge("7", "9223372036854775808", "12", "PREREQUISITE");

        assertEquals(400, assertThrows(ApiException.class, () -> controller.updateNode("11", withoutVersion)).status);
        assertEquals(400, assertThrows(ApiException.class, () -> controller.createEdge(overflow)).status);
        verifyNoInteractions(service);
    }

    private static Set<String> fields(Set<? extends ConstraintViolation<?>> violations) {
        return violations.stream().map(item -> item.getPropertyPath().toString()).collect(Collectors.toSet());
    }
}
