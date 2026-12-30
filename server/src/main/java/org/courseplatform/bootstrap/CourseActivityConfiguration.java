package org.courseplatform.bootstrap;

import org.courseplatform.course.api.CourseActivityPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.ObjectProvider;

@Configuration
public class CourseActivityConfiguration {
    @Bean CourseActivityPort courseActivities(ObjectProvider<CourseActivityPort.Contributor> contributors) {
        // Task modules register contributors as they are implemented; no reverse course -> task package dependency.
        return id -> contributors.orderedStream().flatMap(reader -> reader.blockers(id).stream()).toList();
    }
}
