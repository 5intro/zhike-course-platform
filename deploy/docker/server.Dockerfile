FROM maven:3.9.11-eclipse-temurin-21 AS build
WORKDIR /workspace
COPY server/pom.xml server/pom.xml
COPY database/migrations database/migrations
COPY server/src server/src
RUN mvn -B -f server/pom.xml -DskipTests package

FROM eclipse-temurin:21-jre-jammy
WORKDIR /app
COPY --from=build --chown=10001:10001 /workspace/server/target/course-platform-server-0.1.0.jar /app/app.jar
USER 10001:10001
ENV SERVER_PORT=8080
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
