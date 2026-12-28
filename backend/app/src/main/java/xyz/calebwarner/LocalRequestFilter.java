package xyz.calebwarner;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Collections;

/**
 * Rejects requests that other websites make through the visitor's browser. CORS alone would only hide the
 * response: the request would still run. Browsers leave Origin out of some requests, such as links and images,
 * but mark those Sec-Fetch-Site. The Host check stops a site whose name was repointed at this machine.
 */
@Order(Ordered.HIGHEST_PRECEDENCE)
class LocalRequestFilter extends OncePerRequestFilter {

    private final String uiOrigin;

    LocalRequestFilter(String uiOrigin) {
        this.uiOrigin = uiOrigin;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        boolean originAllowed = Collections.list(request.getHeaders(HttpHeaders.ORIGIN)).stream()
                .allMatch(uiOrigin::equals);
        boolean crossSite = "cross-site".equalsIgnoreCase(request.getHeader("Sec-Fetch-Site"));
        if (originAllowed && !crossSite && LocalModeConfig.LOOPBACK_HOSTS.contains(request.getServerName())) {
            chain.doFilter(request, response);
        } else {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
        }
    }
}
