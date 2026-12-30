package xyz.calebwarner.user;

public interface Users {

    /** Creates the one user of local mode, unless it exists already. */
    void createLocalUser();

    /** The id of the one user of local mode, who must exist. */
    long localUserId();
}
