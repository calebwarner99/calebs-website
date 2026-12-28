package xyz.calebwarner.backup;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import xyz.calebwarner.LocalOnly;

@RestController
@LocalOnly
class BackupController {

    private static final Logger LOG = LoggerFactory.getLogger(BackupController.class);

    private final Backups backups;

    BackupController(Backups backups) {
        this.backups = backups;
    }

    @PostMapping("/backups")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void create() {
        backups.create();
    }

    /** The reason is only ever shown on this machine. */
    @ExceptionHandler
    ProblemDetail failed(BackupFailedException e) {
        LOG.error("Backup failed", e);
        return ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR, e.getMessage());
    }
}
