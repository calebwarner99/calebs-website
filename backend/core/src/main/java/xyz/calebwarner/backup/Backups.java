package xyz.calebwarner.backup;

public interface Backups {

    /**
     * Backs up the database to a new file.
     *
     * @throws BackupFailedException if there is no complete backup, with a message that says why
     */
    void create();
}
