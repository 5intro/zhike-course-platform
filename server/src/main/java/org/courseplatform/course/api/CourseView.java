package org.courseplatform.course.api;

public record CourseView(String id, String code, String term, String title, String intro, String syllabus,
                         String status, int version, String teacherNames) {}
