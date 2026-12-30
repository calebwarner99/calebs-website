package xyz.calebwarner.user;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class JdbcUsers implements Users {

    private final JdbcClient jdbc;

    JdbcUsers(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void createLocalUser() {
        jdbc.sql("INSERT INTO site_user (is_local) VALUES (true) ON CONFLICT DO NOTHING").update();
    }

    @Override
    public long localUserId() {
        return jdbc.sql("SELECT id FROM site_user WHERE is_local").query(Long.class).single();
    }
}
