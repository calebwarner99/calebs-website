# Build context is backend/: docker build -f backend/app/Dockerfile backend/
FROM maven:3-eclipse-temurin-25 AS build
WORKDIR /src
COPY . .
RUN mvn -B -DskipTests package

FROM eclipse-temurin:25-jre
WORKDIR /app
COPY --from=build /src/app/target/app-*.jar app.jar
USER 1000
EXPOSE 8080
# server.port reads ${PORT:8080}
ENTRYPOINT ["java", "-jar", "app.jar"]
