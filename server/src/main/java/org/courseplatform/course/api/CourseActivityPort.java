package org.courseplatform.course.api;

import java.util.List;

public interface CourseActivityPort {
    List<String> blockers(long courseId);
    interface Contributor { List<String> blockers(long courseId); }
}
