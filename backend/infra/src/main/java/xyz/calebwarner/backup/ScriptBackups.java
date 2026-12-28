package xyz.calebwarner.backup;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

/** Runs the same script as dev.cmd does. Which database it backs up is part of the command. */
@Component
class ScriptBackups implements Backups {

    private final List<String> command;

    ScriptBackups(@Value("${app.backup-command}") List<String> command) {
        this.command = command;
    }

    /** One at a time. The script limits how long it takes. */
    @Override
    public synchronized void create() {
        if (command.isEmpty()) {
            throw new BackupFailedException("Backups are not set up for this backend (app.backup-command).");
        }
        try {
            Process process = new ProcessBuilder(command).redirectErrorStream(true).start();
            process.getOutputStream().close();
            String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8).strip();
            if (process.waitFor() != 0) {
                throw new BackupFailedException(output);
            }
        } catch (IOException e) {
            throw new BackupFailedException("The backup script did not run: " + e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BackupFailedException("The backup was interrupted.", e);
        }
    }
}
