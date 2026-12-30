package xyz.calebwarner.finance;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import xyz.calebwarner.TestDatabase;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "app.local-mode=true")
@AutoConfigureMockMvc
@Import(TestDatabase.class)
@Transactional
class CsvMappingEndpointTests {

    private static final String MAPPINGS = "/finance/csv-mappings";

    private static final String SAVED = """
            [{"csvName": "dining out", "bucket": "Restaurants"}, {"csvName": "transfers", "bucket": null}]
            """;

    @Autowired
    private MockMvc mvc;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private CsvMappings mappings;

    @Test
    void startsWithoutAny() throws Exception {
        expectMappings("[]");
    }

    @Test
    void remembersABucketOrIgnoreByLowercaseName() throws Exception {
        save("""
                [{"csvName": "Transfers", "bucket": null}, {"csvName": "DINING out", "bucket": "Restaurants"}]
                """);
        expectMappings(SAVED);
    }

    @Test
    void replacesTheOnesForTheSameNamesAndKeepsTheOthers() throws Exception {
        save(SAVED);
        save("""
                [{"csvName": "TRANSFERS", "bucket": "Savings"}, {"csvName": "Fuel", "bucket": "Gas"}]
                """);
        save("""
                [{"csvName": "fuel", "bucket": null}]
                """);
        save("[]");
        expectMappings("""
                [{"csvName": "dining out", "bucket": "Restaurants"},
                 {"csvName": "fuel", "bucket": null},
                 {"csvName": "transfers", "bucket": "Savings"}]
                """);
    }

    @Test
    void takesTheLastOfTheSameName() throws Exception {
        save("""
                [{"csvName": "fuel", "bucket": "Groceries"}, {"csvName": "Fuel", "bucket": "Gas"}]
                """);
        expectMappings("""
                [{"csvName": "fuel", "bucket": "Gas"}]
                """);
    }

    /** PostgreSQL's lower() would make both an "i". */
    @Test
    void keepsNamesApartThatOnlyTheDatabaseFindsEqual() throws Exception {
        save("""
                [{"csvName": "\\u0130", "bucket": "Gas"}, {"csvName": "i", "bucket": null}]
                """);
        expectMappings("""
                [{"csvName": "i", "bucket": null}, {"csvName": "i\\u0307", "bucket": "Gas"}]
                """);
    }

    @Test
    void takesTheLongestName() throws Exception {
        String longest = "\u4e00\u4e8c\u4e09\u56db\u4e94".repeat(100);
        String body = "[{\"csvName\": \"" + longest + "\", \"bucket\": \"" + longest.repeat(10) + "\"}]";
        save(body);
        expectMappings(body);
        expectRejected(body.replace("[{\"csvName\": \"", "[{\"csvName\": \"x"));
    }

    @Test
    void hidesTheMappingsOfAnotherUserAndLeavesThemAlone() throws Exception {
        long otherUser = addUser();
        List<CsvMapping> others = List.of(new CsvMapping("transfers", "Not yours"));
        mappings.save(otherUser, others);

        expectMappings("[]");
        save(SAVED);
        expectMappings(SAVED);
        assertThat(mappings.list(otherUser)).isEqualTo(others);
    }

    @Test
    void deletingAUserDeletesTheirMappingsOnly() throws Exception {
        long otherUser = addUser();
        mappings.save(otherUser, List.of(new CsvMapping("transfers", null)));
        save(SAVED);

        jdbc.sql("DELETE FROM site_user WHERE id = ?").param(otherUser).update();

        assertThat(mappings.list(otherUser)).isEmpty();
        expectMappings(SAVED);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "", "{}", "[null]", "[{}]",
            "[{\"csvName\": null, \"bucket\": \"Gas\"}]",
            "[{\"csvName\": \"\", \"bucket\": \"Gas\"}]",
            "[{\"csvName\": \"\\u200b\", \"bucket\": \"Gas\"}]",
            "[{\"csvName\": \"a\\u0000\", \"bucket\": \"Gas\"}]",
            "[{\"csvName\": \"a\", \"bucket\": \"\"}]",
            "[{\"csvName\": \"a\", \"bucket\": \"\\u00a0\"}]",
            "[{\"csvName\": \"a\", \"bucket\": \"\\u0000a\"}]",
            "[{\"csvName\": \"fine\", \"bucket\": \"Gas\"}, {\"csvName\": \" \", \"bucket\": \"Gas\"}]"})
    void rejectsWhatIsNoMapping(String body) throws Exception {
        expectRejected(body);
        assertThat(jdbc.sql("SELECT count(*) FROM csv_mapping WHERE csv_name = 'fine'").query(Long.class).single())
                .isZero();
    }

    private void save(String body) throws Exception {
        mvc.perform(put(MAPPINGS).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isNoContent());
    }

    private void expectRejected(String body) throws Exception {
        mvc.perform(put(MAPPINGS).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest());
    }

    /** Strict, so also in this order and without an id or user. */
    private void expectMappings(String json) throws Exception {
        mvc.perform(get(MAPPINGS))
                .andExpect(status().isOk())
                .andExpect(content().json(json, JsonCompareMode.STRICT));
    }

    private long addUser() {
        return jdbc.sql("INSERT INTO site_user DEFAULT VALUES RETURNING id").query(Long.class).single();
    }
}
