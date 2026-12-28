package xyz.calebwarner.backup;

import org.junit.jupiter.api.Test;

import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Runs `java` as the script, because it is there wherever these tests run. */
class ScriptBackupsTests {

    private static final String JAVA = Path.of(System.getProperty("java.home"), "bin", "java").toString();

    @Test
    void succeedsWhenTheScriptDoes() {
        assertThatCode(() -> new ScriptBackups(List.of(JAVA, "-version")).create()).doesNotThrowAnyException();
    }

    @Test
    void failsWithWhatTheScriptSaid() {
        assertThatThrownBy(() -> new ScriptBackups(List.of(JAVA, "--no-such-option")).create())
                .isInstanceOf(BackupFailedException.class)
                .hasMessageContaining("no-such-option");
    }

    @Test
    void failsWhenTheScriptDoesNotExist() {
        assertThatThrownBy(() -> new ScriptBackups(List.of("no-such-program")).create())
                .isInstanceOf(BackupFailedException.class)
                .hasMessageContaining("did not run");
    }

    @Test
    void failsWhenNotSetUp() {
        assertThatThrownBy(() -> new ScriptBackups(List.of()).create())
                .isInstanceOf(BackupFailedException.class)
                .hasMessageContaining("not set up");
    }
}
