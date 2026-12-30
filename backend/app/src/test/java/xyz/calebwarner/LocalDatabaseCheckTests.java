package xyz.calebwarner;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.core.env.CommandLinePropertySource;
import org.springframework.core.env.MapPropertySource;

import java.util.Map;
import java.util.Properties;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class LocalDatabaseCheckTests {

    /** RFC 2606 reserves `.invalid`, so this can never reach a real database. */
    private static final String REMOTE = "jdbc:postgresql://db.invalid:5432/site?sslmode=require";

    /** Port 1: nothing answers there, should the check ever let it through. */
    private static final String LOCAL = "jdbc:postgresql://localhost:1/test";

    @ParameterizedTest
    @ValueSource(strings = {
            "--spring.datasource.url=" + REMOTE,
            "--spring.datasource.url=" + LOCAL + "?host=db.invalid",
            "--spring.datasource.url=" + LOCAL + "?PGHOST=db.invalid",
            "--spring.flyway.url=" + REMOTE,
            "--spring.flyway.url=" + LOCAL + "?PGHOST=db.invalid",
            "--spring.datasource.hikari.data-source-class-name=org.postgresql.ds.PGSimpleDataSource"})
    void refusesToStartInLocalModeWithARemoteDatabase(String databaseSettings) {
        assertThatThrownBy(() -> start("true", databaseSettings))
                .hasRootCauseInstanceOf(IllegalStateException.class)
                .rootCause()
                .hasMessageContaining("Local mode needs a database on this machine");
    }

    @Test
    void doesNotCheckTheDatabaseWithLocalModeOff() {
        assertThatThrownBy(() -> start("false", "--spring.datasource.url=" + REMOTE))
                .rootCause()
                .hasMessageContaining("db.invalid");
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "jdbc:postgresql://localhost:5433/test",
            "jdbc:postgresql://localhost/test?loggerLevel=OFF",
            "jdbc:postgresql://127.0.0.1:5432/test",
            "jdbc:postgresql://[::1]:5432/test",
            "jdbc:postgresql://localhost:5432,127.0.0.1:5433/test",
            "jdbc:postgresql:test"})
    void acceptsADatabaseOnThisMachine(String url) {
        assertThat(LocalDatabaseCheck.isLocal(url, new Properties())).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            REMOTE,
            "jdbc:postgresql://localhost.example.com/test",
            "jdbc:postgresql://localhost:5432,db.example.com:5432/test",
            "jdbc:postgresql://localhost@db.example.com/test",
            LOCAL + "?host=db.invalid",
            LOCAL + "?PGHOST=db.invalid",
            LOCAL + "?PGHOST=localhost,db.invalid",
            "jdbc:other://localhost/test"})
    void rejectsAnyOther(String url) {
        assertThat(LocalDatabaseCheck.isLocal(url, new Properties())).isFalse();
    }

    @Test
    void rejectsARemoteHostInTheConnectionProperties() {
        Properties properties = new Properties();
        properties.setProperty("PGHOST", "db.invalid");

        assertThat(LocalDatabaseCheck.isLocal("jdbc:postgresql:test", properties)).isFalse();
    }

    private static void start(String localMode, String databaseSettings) {
        // The first source wins, so LOCAL applies only when databaseSettings has no datasource URL.
        new SpringApplicationBuilder(AppApplication.class)
                .initializers(context -> context.getEnvironment().getPropertySources().addAfter(
                        CommandLinePropertySource.COMMAND_LINE_PROPERTY_SOURCE_NAME,
                        new MapPropertySource("local", Map.of("spring.datasource.url", LOCAL))))
                .run(
                        "--app.local-mode=" + localMode,
                        "--server.port=0",
                        databaseSettings,
                        "--spring.datasource.username=test",
                        "--spring.datasource.password=test",
                        "--spring.datasource.hikari.connection-timeout=1000").close();
    }
}
