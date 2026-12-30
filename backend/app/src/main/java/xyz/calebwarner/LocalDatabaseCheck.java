package xyz.calebwarner;

import com.zaxxer.hikari.HikariDataSource;
import org.postgresql.Driver;
import org.postgresql.PGProperty;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.core.env.Environment;

import javax.sql.DataSource;
import java.util.Properties;
import java.util.stream.Stream;

/**
 * Stops startup in local mode unless the database is on this machine. Beans are checked as they are created,
 * before anything connects.
 */
class LocalDatabaseCheck implements BeanPostProcessor {

    LocalDatabaseCheck(Environment environment) {
        // With a URL of its own, Flyway connects through a DataSource that is not a bean.
        String flywayUrl = environment.getProperty("spring.flyway.url");
        if (flywayUrl != null) {
            require(isLocal(flywayUrl, new Properties()));
        }
    }

    @Override
    public Object postProcessAfterInitialization(Object bean, String beanName) {
        if (bean instanceof DataSource dataSource) {
            require(isLocal(dataSource));
        }
        return bean;
    }

    private static void require(boolean local) {
        if (!local) {
            throw new IllegalStateException("Local mode needs a database on this machine, at localhost. "
                    + "Point the backend at one, or turn local mode off (app.local-mode).");
        }
    }

    /** False when Hikari would connect some other way than with its URL. */
    private static boolean isLocal(DataSource dataSource) {
        return dataSource instanceof HikariDataSource hikari
                && hikari.getDataSourceClassName() == null
                && hikari.getDataSource() == null
                && hikari.getJdbcUrl() instanceof String url
                && isLocal(url, hikari.getDataSourceProperties());
    }

    /** Asks the driver, because parameters in the URL can replace the host it starts with. */
    static boolean isLocal(String jdbcUrl, Properties connectionProperties) {
        Properties parsed = Driver.parseURL(jdbcUrl, connectionProperties);
        return parsed != null
                && PGProperty.PG_HOST.getOrDefault(parsed) instanceof String hosts
                && Stream.of(hosts.split(",", -1)).allMatch(LocalModeConfig.LOOPBACK_HOSTS::contains);
    }
}
