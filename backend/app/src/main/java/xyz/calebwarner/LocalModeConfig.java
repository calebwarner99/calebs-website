package xyz.calebwarner;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.web.server.ConfigurableWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import xyz.calebwarner.user.Users;

import java.net.InetAddress;
import java.util.Set;

/** What local mode adds: only this machine can reach the backend, and the backend only a database on it. */
@Configuration
@LocalOnly
class LocalModeConfig {

    static final Set<String> LOOPBACK_HOSTS = Set.of("localhost", "127.0.0.1", "[::1]");

    /** Static, so that it exists before the DataSource it checks. */
    @Bean
    static LocalDatabaseCheck localDatabaseCheck(Environment environment) {
        return new LocalDatabaseCheck(environment);
    }

    @Bean
    WebServerFactoryCustomizer<ConfigurableWebServerFactory> loopbackOnly() {
        return factory -> factory.setAddress(InetAddress.getLoopbackAddress());
    }

    @Bean
    LocalRequestFilter localRequestFilter(@Value("${app.local-ui-origin}") String uiOrigin) {
        return new LocalRequestFilter(uiOrigin);
    }

    @Bean
    ApplicationRunner createLocalUser(Users users) {
        return _ -> users.createLocalUser();
    }

    @Bean
    CurrentUser localUser(Users users) {
        return users::localUserId;
    }
}
