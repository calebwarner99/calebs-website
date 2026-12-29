package xyz.calebwarner.vehicle;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import xyz.calebwarner.TestDatabase;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "app.local-mode=true")
@AutoConfigureMockMvc
@Import(TestDatabase.class)
@Transactional
class VehicleProfileEndpointTests {

    private static final String PROFILES = "/vehicle/profiles";
    private static final String PROFILE = "/vehicle/profiles/{id}";

    /** Every value differs, so that two mixed up columns show. */
    private static final String SAMPLE = """
            {
              "name": "Sample profile",
              "owner": {
                "name": "Sample Owner",
                "address1": "1 Example Street",
                "address2": "Example City",
                "phone": "555-0100",
                "email": "owner@example.com"
              },
              "vehicle": {
                "make": "Sample Make",
                "model": "Sample Model",
                "year": "2020",
                "licensePlate": "SAMPLE1",
                "vin": "SAMPLEVIN"
              }
            }
            """;

    private static final String CHANGED = """
            {
              "name": "Changed profile",
              "owner": {"name": "A", "address1": "B", "address2": "C", "phone": "D", "email": "E"},
              "vehicle": {"make": "F", "model": "G", "year": "H", "licensePlate": "I", "vin": ""}
            }
            """;

    private static final VehicleProfile ANOTHER_USERS = new VehicleProfile(
            "Not yours",
            new Owner("Other Owner", "", "", "", ""),
            new Vehicle("Other Make", "", "", "", ""));

    @Autowired
    private MockMvc mvc;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private VehicleProfiles profiles;

    @Test
    void savesAProfileAndReturnsIt() throws Exception {
        int id = create(SAMPLE);

        mvc.perform(get(PROFILE, id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(content().json(SAMPLE));
    }

    @Test
    void listsProfilesByName() throws Exception {
        mvc.perform(get(PROFILES)).andExpect(status().isOk()).andExpect(jsonPath("$", empty()));
        int sample = create(SAMPLE);
        int changed = create(CHANGED);

        mvc.perform(get(PROFILES))
                .andExpect(jsonPath("$[*].name", contains("Changed profile", "Sample profile")))
                .andExpect(jsonPath("$[*].id", contains(changed, sample)))
                .andExpect(jsonPath("$[0].owner").doesNotExist());
    }

    @Test
    void updatesOnlyThatProfile() throws Exception {
        int id = create(SAMPLE);
        int untouched = create(SAMPLE);

        mvc.perform(put(PROFILE, id).contentType(MediaType.APPLICATION_JSON).content(CHANGED))
                .andExpect(status().isNoContent());

        mvc.perform(get(PROFILE, id)).andExpect(content().json(CHANGED));
        mvc.perform(get(PROFILE, untouched)).andExpect(content().json(SAMPLE));
    }

    @Test
    void deletesOnlyThatProfile() throws Exception {
        int id = create(SAMPLE);
        int untouched = create(SAMPLE);

        mvc.perform(delete(PROFILE, id)).andExpect(status().isNoContent());

        mvc.perform(get(PROFILE, id)).andExpect(status().isNotFound());
        mvc.perform(get(PROFILES)).andExpect(jsonPath("$[*].id", contains(untouched)));
    }

    @Test
    void returnsNotFoundForAnUnknownProfile() throws Exception {
        expectNotFound(999_999);
    }

    @Test
    void hidesTheProfilesOfAnotherUser() throws Exception {
        long otherUser = addUser();
        long id = profiles.create(otherUser, ANOTHER_USERS);

        expectNotFound(id);

        mvc.perform(get(PROFILES)).andExpect(jsonPath("$", empty()));
        assertThat(profiles.find(otherUser, id)).contains(ANOTHER_USERS);
    }

    @Test
    void deletingAUserDeletesTheirProfilesOnly() throws Exception {
        create(SAMPLE);
        long otherUser = addUser();
        profiles.create(otherUser, ANOTHER_USERS);

        jdbc.sql("DELETE FROM site_user WHERE id = ?").param(otherUser).update();

        assertThat(jdbc.sql("SELECT name FROM vehicle_profile").query(String.class).list())
                .containsExactly("Sample profile");
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "",
            "{}",
            "{\"name\": \"No fields\"}",
            "{\"name\": \"Empty fields\", \"owner\": {}, \"vehicle\": {}}"})
    void rejectsAnIncompleteProfile(String body) throws Exception {
        expectRejected(body);
    }

    @ParameterizedTest
    @ValueSource(strings = {"\"\"", "\"  \"", "null", "\"\\u00a0\\u00a0\"", "\"\\u200b\"", "\"\\u0000\""})
    void rejectsAProfileWithoutAName(String name) throws Exception {
        expectRejected(SAMPLE.replace("\"Sample profile\"", name));
    }

    @ParameterizedTest
    @ValueSource(strings = {"Sample profile", "Sample Owner", "SAMPLEVIN"})
    void rejectsTextThatCannotBeStored(String text) throws Exception {
        expectRejected(SAMPLE.replace(text, text + "\\u0000"));
    }

    @Test
    void acceptsAnyOtherText() throws Exception {
        String body = SAMPLE
                .replace("Sample profile", "\\u00a0É 車 \uD83D\uDE97")
                .replace("1 Example Street", "Two\\nlines\\u200b");

        mvc.perform(get(PROFILE, create(body))).andExpect(content().json(body));
    }

    @ParameterizedTest
    @ValueSource(strings = {"abc", "1.5", "99999999999999999999"})
    void rejectsAMalformedId(String id) throws Exception {
        mvc.perform(get(PROFILE, id)).andExpect(status().isBadRequest());
        mvc.perform(put(PROFILE, id).contentType(MediaType.APPLICATION_JSON).content(SAMPLE))
                .andExpect(status().isBadRequest());
        mvc.perform(delete(PROFILE, id)).andExpect(status().isBadRequest());
    }

    private void expectRejected(String body) throws Exception {
        int id = create(SAMPLE);

        mvc.perform(post(PROFILES).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest());
        mvc.perform(put(PROFILE, id).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest());

        mvc.perform(get(PROFILES)).andExpect(jsonPath("$[*].id", contains(id)));
        mvc.perform(get(PROFILE, id)).andExpect(content().json(SAMPLE));
    }

    private void expectNotFound(long id) throws Exception {
        mvc.perform(get(PROFILE, id)).andExpect(status().isNotFound());
        mvc.perform(put(PROFILE, id).contentType(MediaType.APPLICATION_JSON).content(CHANGED))
                .andExpect(status().isNotFound());
        mvc.perform(delete(PROFILE, id)).andExpect(status().isNotFound());
    }

    private int create(String body) throws Exception {
        String response = mvc.perform(post(PROFILES).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(content().json(body))
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(response, "$.id");
    }

    private long addUser() {
        return jdbc.sql("INSERT INTO site_user DEFAULT VALUES RETURNING id").query(Long.class).single();
    }
}
