package org.courseplatform.bootstrap;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import java.time.Clock;
import org.mybatis.spring.annotation.MapperScan;
import org.apache.ibatis.annotations.Mapper;

@SpringBootApplication(scanBasePackages = "org.courseplatform")
@MapperScan(basePackages = "org.courseplatform", annotationClass = Mapper.class)
public class CoursePlatformApplication {
    public static void main(String[] args) { SpringApplication.run(CoursePlatformApplication.class, args); }
    @Bean Clock clock() { return Clock.systemUTC(); }
}
