package xyz.calebwarner;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
class CorsConfig implements WebMvcConfigurer {

    private final String[] allowedOrigins;

    CorsConfig(@Value("${app.local-mode}") boolean localMode,
               @Value("${app.local-ui-origin}") String localUiOrigin,
               @Value("${app.cors.allowed-origins}") String[] allowedOrigins) {
        this.allowedOrigins = localMode ? new String[] {localUiOrigin} : allowedOrigins;
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/**")
                .allowedOrigins(allowedOrigins)
                .allowedMethods("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE");
    }
}
