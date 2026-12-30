package org.courseplatform.classroom.api;

import java.time.LocalDate;

public record ClassView(String id,String name,String grade,String major,String headTeacherName,LocalDate foundedOn,long studentCount) {}
