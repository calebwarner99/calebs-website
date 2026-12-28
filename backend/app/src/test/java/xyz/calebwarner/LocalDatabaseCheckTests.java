package xyz.calebwarner;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.SpringApplication;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class LocalDatabaseCheckTests {

    /** RFC 2606 reserves `.invalid`, so this can never reach a real database. */
    private static final String REMOTE = "jdbc:postgresql://db.invalid:5432/site?sslmode=require";

    @Test
    void refusesToStartInLocalModeWithARemoteDatabase() {
        assertThatThrownBy(() -> start("true"))
                .hasRootCauseInstanceOf(IllegalStateException.class)
                .rootCause()
                .hasMessageContaining("Local mode needs a database on this machine");
    }

    @Test
    void doesNotCheckTheDatabaseWithLocalModeOff() {
        assertThatThrownBy(() -> start("false"))
                .rootCause()
                .hasMessageContaining("db.invalid");
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "jdbc:postgresql://localhost:5433/test",
            "jdbc:postgresql://localhost/test?loggerLevel=OFF",
            "jdbc:postgresql://127.0.0.1:5432/test",
            "jdbc:postgresql://[::1]:5432/test"})
    void acceptsADatabaseOnThisMachine(String url) {
        assertThat(LocalDatabaseCheck.isLocal(url)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            REMOTE,
            "jdbc:postgresql://localhost.example.com/test",
            "jdbc:postgresql://localhost:5432,db.example.com:5432/test",
            "jdbc:postgresql://localhost@db.example.com/test",
            "jdbc:postgresql:test"})
    void rejectsAnyOther(String url) {
        assertThat(LocalDatabaseCheck.isLocal(url)).isFalse();
    }

    private static void start(String localMode) {
        SpringApplication.run(AppApplication.class,
                "--app.local-mode=" + localMode,
                "--server.port=0",
                "--spring.datasource.url=" + REMOTE,
                "--spring.datasource.username=test",
                "--spring.datasource.password=test",
                "--spring.datasource.hikari.connection-timeout=1000").close();
    }
}
