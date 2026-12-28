package xyz.calebwarner;

import org.apache.catalina.connector.Connector;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.tomcat.TomcatWebServer;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import xyz.calebwarner.user.Users;

import java.net.InetAddress;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "app.local-mode=true", webEnvironment = WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@Import({TestDatabase.class, LocalOnlyTestController.class})
class LocalModeTests {

    private static final String UI = "http://localhost:4200";

    @Autowired
    private MockMvc mvc;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private Users users;

    @Autowired
    private LocalOnlyTestController controller;

    @Autowired
    private WebServerApplicationContext context;

    @Test
    void localOnlyEndpointWorksForTheLocalUi() throws Exception {
        mvc.perform(post("/local-only-test").header(HttpHeaders.ORIGIN, UI))
                .andExpect(status().isOk())
                .andExpect(content().string("saved"))
                .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, UI));
    }

    @Test
    void allowsThePreflightOfTheLocalUi() throws Exception {
        mvc.perform(options("/local-only-test")
                        .header(HttpHeaders.ORIGIN, UI)
                        .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST"))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, UI));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "https://calebwarner.xyz", "https://example.com", "http://localhost:4201", "http://localhost", "null"})
    void rejectsAnyOtherOriginBeforeItReachesTheEndpoint(String origin) throws Exception {
        int before = controller.calls;

        mvc.perform(post("/local-only-test").header(HttpHeaders.ORIGIN, origin))
                .andExpect(status().isForbidden());

        assertThat(controller.calls).isEqualTo(before);
    }

    @Test
    void rejectsAnotherOriginSentBesideTheAllowedOne() throws Exception {
        mvc.perform(post("/local-only-test").header(HttpHeaders.ORIGIN, UI, "https://example.com"))
                .andExpect(status().isForbidden());
    }

    @Test
    void rejectsACrossSiteRequestWithoutAnOriginBeforeItReachesTheEndpoint() throws Exception {
        int before = controller.calls;

        mvc.perform(get("/local-only-test").header("Sec-Fetch-Site", "cross-site"))
                .andExpect(status().isForbidden());

        assertThat(controller.calls).isEqualTo(before);
    }

    /** The UI is on another port of localhost, which browsers call the same site. */
    @ParameterizedTest
    @ValueSource(strings = {"same-site", "same-origin", "none"})
    void acceptsRequestsFromThisMachinesOwnSite(String site) throws Exception {
        mvc.perform(get("/local-only-test").header("Sec-Fetch-Site", site))
                .andExpect(status().isOk());
    }

    @ParameterizedTest
    @ValueSource(strings = {"example.com", "example.com:8080", "api.calebwarner.xyz", "localhost.example.com"})
    void rejectsAnUnexpectedHostBeforeItReachesTheEndpoint(String host) throws Exception {
        int before = controller.calls;

        mvc.perform(get("/local-only-test").header(HttpHeaders.HOST, host))
                .andExpect(status().isForbidden());

        assertThat(controller.calls).isEqualTo(before);
    }

    @ParameterizedTest
    @ValueSource(strings = {"localhost:8080", "127.0.0.1:8080", "[::1]:8080"})
    void acceptsTheHostsOfThisMachine(String host) throws Exception {
        mvc.perform(get("/local-only-test").header(HttpHeaders.HOST, host))
                .andExpect(status().isOk());
    }

    @Test
    void listensOnlyOnTheLoopbackAddress() {
        Connector connector = ((TomcatWebServer) context.getWebServer()).getTomcat().getConnector();

        assertThat(connector.getProperty("address"))
                .isInstanceOfSatisfying(InetAddress.class, address -> assertThat(address.isLoopbackAddress()).isTrue());
    }

    @Test
    void createsOneUserHoweverOftenItStarts() {
        users.createLocalUser();

        assertThat(countUsers()).isOne();
    }

    @Test
    @Transactional
    void theUserTableTakesMoreUsers() {
        jdbc.sql("INSERT INTO site_user DEFAULT VALUES").update();
        jdbc.sql("INSERT INTO site_user DEFAULT VALUES").update();

        assertThat(countUsers()).isEqualTo(3);
    }

    private long countUsers() {
        return jdbc.sql("SELECT count(*) FROM site_user").query(Long.class).single();
    }
}
