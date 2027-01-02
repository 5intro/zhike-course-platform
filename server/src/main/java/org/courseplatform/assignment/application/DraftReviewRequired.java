package org.courseplatform.assignment.application;

import org.courseplatform.platform.web.ApiException;

final class DraftReviewRequired extends ApiException {
    DraftReviewRequired(String message) {
        super(409, "ASSIGNMENT_DRAFT_REVIEW_REQUIRED", message);
    }
}
