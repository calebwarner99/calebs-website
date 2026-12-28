package xyz.calebwarner;

import com.zaxxer.hikari.HikariDataSource;
import org.springframework.beans.factory.config.BeanPostProcessor;

import javax.sql.DataSource;
import java.net.URI;

/** Stops startup in local mode, before anything connects, unless the database is on this machine. */
class LocalDatabaseCheck implements BeanPostProcessor {

    @Override
    public Object postProcessAfterInitialization(Object bean, String beanName) {
        if (bean instanceof DataSource dataSource && !isLocal(dataSource)) {
            throw new IllegalStateException("Local mode needs a database on this machine, at localhost. "
                    + "Point the backend at one, or turn local mode off (app.local-mode).");
        }
        return bean;
    }

    private static boolean isLocal(DataSource dataSource) {
        return dataSource instanceof HikariDataSource hikari
                && hikari.getJdbcUrl() instanceof String url
                && isLocal(url);
    }

    /** False when the URL names several hosts, or none. */
    static boolean isLocal(String jdbcUrl) {
        String host = URI.create(jdbcUrl.replaceFirst("^jdbc:", "")).getHost();
        return host != null && LocalModeConfig.LOOPBACK_HOSTS.contains(host);
    }
}
