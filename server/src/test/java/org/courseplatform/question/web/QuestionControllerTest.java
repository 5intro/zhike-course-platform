package org.courseplatform.question.web;

import java.util.List;
import org.courseplatform.identity.api.CurrentUser;
import org.courseplatform.platform.web.ApiException;
import org.courseplatform.question.application.QuestionService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class QuestionControllerTest {
    @AfterEach void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test void nonTeachersCannotEnterQuestionEndpoints() {
        var service = mock(QuestionService.class);
        var controller = new QuestionController(service);
        for (String role : List.of("STUDENT", "ADMIN")) {
            var user = new CurrentUser.Principal() {
                public long id() { return 1; }
                public String role() { return role; }
            };
            SecurityContextHolder.getContext().setAuthentication(
                    new UsernamePasswordAuthenticationToken(user, null, List.of()));
            assertEquals(404, assertThrows(ApiException.class, controller::checkRole).status);
        }
        verifyNoInteractions(service);
    }
}
