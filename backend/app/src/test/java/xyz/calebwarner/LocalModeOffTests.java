package xyz.calebwarner;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Sets nothing, so it also covers that local mode is off by default. */
@SpringBootTest
@AutoConfigureMockMvc
@Import({TestDatabase.class, LocalOnlyTestController.class})
class LocalModeOffTests {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private JdbcClient jdbc;

    @Test
    void localOnlyEndpointDoesNotExist() throws Exception {
        mvc.perform(get("/local-only-test")).andExpect(status().isNotFound());
        mvc.perform(post("/local-only-test")).andExpect(status().isNotFound());
        mvc.perform(post("/backups")).andExpect(status().isNotFound());
        mvc.perform(get("/vehicle/profiles")).andExpect(status().isNotFound());
        mvc.perform(post("/vehicle/profiles")).andExpect(status().isNotFound());
        mvc.perform(get("/vehicle/profiles/1")).andExpect(status().isNotFound());
        mvc.perform(put("/vehicle/profiles/1")).andExpect(status().isNotFound());
        mvc.perform(delete("/vehicle/profiles/1")).andExpect(status().isNotFound());
        mvc.perform(post("/workout/my-workouts")).andExpect(status().isNotFound());
        mvc.perform(put("/workout/my-workouts/1")).andExpect(status().isNotFound());
        mvc.perform(delete("/workout/my-workouts/1")).andExpect(status().isNotFound());
        mvc.perform(get("/finance/reviews")).andExpect(status().isNotFound());
        mvc.perform(post("/finance/reviews")).andExpect(status().isNotFound());
        mvc.perform(get("/finance/reviews/1")).andExpect(status().isNotFound());
        mvc.perform(put("/finance/reviews/1")).andExpect(status().isNotFound());
        mvc.perform(delete("/finance/reviews/1")).andExpect(status().isNotFound());
        mvc.perform(get("/finance/csv-mappings")).andExpect(status().isNotFound());
        mvc.perform(put("/finance/csv-mappings")).andExpect(status().isNotFound());
    }

    @Test
    void createsNoUser() {
        assertThat(jdbc.sql("SELECT count(*) FROM site_user").query(Long.class).single()).isZero();
    }

    @Test
    void acceptsThePublicSiteAndItsHost() throws Exception {
        mvc.perform(get("/workout/workouts")
                        .header(HttpHeaders.HOST, "api.calebwarner.xyz")
                        .header(HttpHeaders.ORIGIN, "https://calebwarner.xyz"))
                .andExpect(status().isOk());
    }
}
