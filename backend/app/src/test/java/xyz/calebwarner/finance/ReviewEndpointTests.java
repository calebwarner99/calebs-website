package xyz.calebwarner.finance;

import com.jayway.jsonpath.JsonPath;
import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import xyz.calebwarner.CurrentUser;
import xyz.calebwarner.TestDatabase;

import javax.sql.DataSource;
import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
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
class ReviewEndpointTests {

    private static final String REVIEWS = "/finance/reviews";
    private static final String REVIEW = "/finance/reviews/{id}";

    /** Every kind of Step, with several Checklists and Notes, and every kind of amount. */
    private static final String FULL = """
            {
              "name": "Sample",
              "startMonth": "2025-12",
              "endMonth": "2026-02",
              "steps": [
                {"kind": "NOTES", "title": "First thoughts", "notes": "Two\\nlines", "viewed": false,
                 "exported": false, "items": []},
                {"kind": "ASSETS", "title": "Assets", "notes": "", "viewed": false, "exported": false, "items": []},
                {"kind": "LIABILITIES", "title": "Owed", "notes": "", "viewed": false, "exported": false, "items": []},
                {"kind": "NET_WORTH", "title": "Net Worth", "notes": "", "viewed": true, "exported": false, "items": []},
                {"kind": "CHECKLIST", "title": "Before", "notes": "", "viewed": false, "exported": false, "items": [
                  {"name": "Sample reminder", "ticked": true},
                  {"name": "Another reminder", "ticked": false}
                ]},
                {"kind": "BUCKETS", "title": "Buckets", "notes": "", "viewed": false, "exported": false, "items": []},
                {"kind": "CHECKLIST", "title": "After", "notes": "", "viewed": false, "exported": false, "items": [
                  {"name": "Sample reminder", "ticked": false}
                ]},
                {"kind": "NOTES", "title": "Notes", "notes": "", "viewed": false, "exported": false, "items": []},
                {"kind": "SUMMARY", "title": "Summary", "notes": "", "viewed": false, "exported": true, "items": []}
              ],
              "assets": [
                {"name": "Savings", "amount": "1234.56"},
                {"name": "Checking", "amount": "-20.05"},
                {"name": "Investments", "amount": null},
                {"name": "Savings", "amount": "9999999999999.99"}
              ],
              "liabilities": [
                {"name": "Credit cards", "amount": "0.00"}
              ],
              "buckets": [
                {"name": "Groceries", "target": "100.10", "actual": "300.30"},
                {"name": "Gas", "target": "0.00", "actual": "-5.00"},
                {"name": "Restaurants", "target": null, "actual": null}
              ]
            }
            """;

    /** Most Steps are removed. */
    private static final String CHANGED = """
            {
              "name": "Changed",
              "startMonth": "2026-03",
              "endMonth": "2026-03",
              "steps": [
                {"kind": "BUCKETS", "title": "Spending", "notes": "", "viewed": false, "exported": false, "items": []},
                {"kind": "CHECKLIST", "title": "Empty", "notes": "", "viewed": false, "exported": false, "items": []}
              ],
              "assets": [],
              "liabilities": [],
              "buckets": [{"name": "GAS", "target": null, "actual": "1.00"}]
            }
            """;

    private static final YearMonth JANUARY = YearMonth.of(2026, 1);
    private static final List<Step> STEPS = List.of(
            new Step(StepKind.ASSETS, "Assets", "", false, false, List.of()),
            new Step(StepKind.CHECKLIST, "Checklist", "", false, false, List.of(new ChecklistItem("Sample", true))),
            new Step(StepKind.BUCKETS, "Buckets", "", false, false, List.of()));

    private static final Review ANOTHER_USERS = new Review(
            "Not yours", JANUARY, JANUARY, STEPS,
            List.of(new Balance("Savings", new BigDecimal("5"))), List.of(), List.of());

    /** The database refuses its Bucket, once the rest of it is written. */
    private static final Review UNSTORABLE = new Review(
            "Unstorable", JANUARY, JANUARY, STEPS,
            List.of(), List.of(), List.of(new Bucket("Null \0 character", null, null)));

    @Autowired
    private MockMvc mvc;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private DataSource dataSource;

    @Autowired
    private Reviews reviews;

    @Autowired
    private CurrentUser user;

    @Test
    void savesAReviewAndReturnsItWhole() throws Exception {
        int id = create(FULL);

        mvc.perform(get(REVIEW, id))
                .andExpect(status().isOk())
                // Strict, as otherwise the order would not matter.
                .andExpect(content().json(FULL.replaceFirst("\\{", "{\"id\": " + id + ","), JsonCompareMode.STRICT));
    }

    @Test
    void savesAReviewWithoutSteps() throws Exception {
        String empty = """
                {"name": "Empty", "startMonth": "2026-01", "endMonth": "2026-01",
                 "steps": [], "assets": [], "liabilities": [], "buckets": []}
                """;
        mvc.perform(get(REVIEW, create(empty))).andExpect(content().json(empty));
    }

    @ParameterizedTest
    @CsvSource({"5, 5.00", "0.1, 0.10", "-0, 0.00", "007.5, 7.50", "-9999999999999.99, -9999999999999.99"})
    void returnsAmountsAsTextWithCents(String amount, String returned) throws Exception {
        String response = mvc.perform(post(REVIEWS)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(FULL.replace("1234.56", amount)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.assets[0].amount").value(returned))
                .andReturn().getResponse().getContentAsString();

        mvc.perform(get(REVIEW, (int) JsonPath.read(response, "$.id")))
                .andExpect(jsonPath("$.assets[0].amount").value(returned));
    }

    @Test
    void replacesOnlyThatReview() throws Exception {
        int id = create(FULL);
        int untouched = create(FULL);

        update(id, CHANGED);

        mvc.perform(get(REVIEW, id)).andExpect(content().json(CHANGED));
        mvc.perform(get(REVIEW, untouched)).andExpect(content().json(FULL));
    }

    /** Several Checklists and Notes with the same titles, whose order alone tells them apart. */
    @Test
    void keepsTheContentsOfEachChecklistAndNotesWhenStepsMove() throws Exception {
        String review = """
                {"name": "Sample", "startMonth": "2026-01", "endMonth": "2026-01", "steps": [%s, %s, %s, %s, %s],
                 "assets": [], "liabilities": [], "buckets": []}
                """;
        String step = """
                {"kind": "%s", "title": "Same", "notes": "%s", "viewed": false, "exported": false, "items": [%s]}
                """;
        String ticked = step.formatted("CHECKLIST", "", "{\"name\": \"Sample reminder\", \"ticked\": true}");
        String empty = step.formatted("CHECKLIST", "", "");
        String unticked = step.formatted("CHECKLIST", "", """
                {"name": "Sample reminder", "ticked": false}, {"name": "Another reminder", "ticked": true}
                """);
        String notes = step.formatted("NOTES", "Sample note", "");
        String otherNotes = step.formatted("NOTES", "Another note", "");
        int id = create(review.formatted(ticked, notes, empty, unticked, otherNotes));

        String moved = review.formatted(unticked, otherNotes, ticked, notes, empty);
        update(id, moved);

        mvc.perform(get(REVIEW, id))
                .andExpect(content().json(moved.replaceFirst("\\{", "{\"id\": " + id + ","), JsonCompareMode.STRICT));
    }

    @Test
    void listsTheMostRecentlyEditedFirst() throws Exception {
        mvc.perform(get(REVIEWS)).andExpect(status().isOk()).andExpect(jsonPath("$", empty()));
        int first = create(FULL);
        int second = create(CHANGED);
        assertThat(second).isGreaterThan(first);

        mvc.perform(get(REVIEWS))
                .andExpect(jsonPath("$[*].id", contains(second, first)))
                .andExpect(jsonPath("$[*].name", contains("Changed", "Sample")))
                .andExpect(jsonPath("$[*].startMonth", contains("2026-03", "2025-12")))
                .andExpect(jsonPath("$[*].endMonth", contains("2026-03", "2026-02")));

        update(first, FULL);
        mvc.perform(get(REVIEWS)).andExpect(jsonPath("$[*].id", contains(first, second)));
    }

    @Test
    void deletesOnlyThatReview() throws Exception {
        int id = create(FULL);
        int untouched = create(FULL);

        mvc.perform(delete(REVIEW, id)).andExpect(status().isNoContent());

        mvc.perform(get(REVIEW, id)).andExpect(status().isNotFound());
        mvc.perform(get(REVIEW, untouched)).andExpect(content().json(FULL));
        expectNoContents(id);
    }

    @Test
    void returnsNotFoundForAnUnknownReview() throws Exception {
        expectNotFound(999_999);
    }

    @Test
    void hidesTheReviewsOfAnotherUser() throws Exception {
        long otherUser = addUser();
        long id = reviews.create(otherUser, ANOTHER_USERS);

        expectNotFound(id);
        mvc.perform(get(REVIEWS)).andExpect(jsonPath("$", empty()));

        assertThat(reviews.find(otherUser, id)).contains(ANOTHER_USERS);
    }

    @Test
    void deletingAUserDeletesTheirReviewsOnly() throws Exception {
        int own = create(FULL);
        long otherUser = addUser();
        long id = reviews.create(otherUser, ANOTHER_USERS);

        jdbc.sql("DELETE FROM site_user WHERE id = ?").param(otherUser).update();

        expectNoContents(id);
        mvc.perform(get(REVIEW, own)).andExpect(content().json(FULL));
    }

    /** Without the transaction around each test, which would hide a missing one. */
    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void savesAWholeReviewOrNothing() {
        long id = reviews.create(user.id(), ANOTHER_USERS);
        try {
            assertThatThrownBy(() -> reviews.create(user.id(), UNSTORABLE))
                    .isInstanceOf(DataIntegrityViolationException.class);
            assertThatThrownBy(() -> reviews.update(user.id(), id, UNSTORABLE))
                    .isInstanceOf(DataIntegrityViolationException.class);

            assertThat(reviews.list(user.id())).extracting(ReviewSummary::id).containsExactly(id);
            assertThat(reviews.find(user.id(), id)).contains(ANOTHER_USERS);
        } finally {
            reviews.delete(user.id(), id);
        }
    }

    /** Also without that transaction, which the refusal would end. */
    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void rejectsBucketNamesThatOnlyTheDatabaseFindsEqual() throws Exception {
        String body = FULL.replace("\"Groceries\"", "\"\\u0130\"").replace("\"Gas\"", "\"i\"");
        long id = reviews.create(user.id(), ANOTHER_USERS);
        try {
            mvc.perform(post(REVIEWS).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest())
                    .andExpect(content().string(""));
            mvc.perform(put(REVIEW, id).contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest())
                    .andExpect(content().string(""));

            assertThat(reviews.list(user.id())).extracting(ReviewSummary::id).containsExactly(id);
            assertThat(reviews.find(user.id(), id)).contains(ANOTHER_USERS);
        } finally {
            reviews.delete(user.id(), id);
        }
    }

    /** Also without that transaction, whose end would give back a connection that a query kept. */
    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void keepsNoDatabaseConnection() throws Exception {
        int poolSize = ((HikariDataSource) dataSource).getMaximumPoolSize();
        for (int i = 0; i <= poolSize; i++) {
            mvc.perform(get(REVIEWS)).andExpect(status().isOk());
            mvc.perform(get(REVIEW, 999_999)).andExpect(status().isNotFound());
        }
    }

    @Test
    void rejectsAnEndBeforeTheStart() throws Exception {
        expectRejected(FULL.replace("2026-02", "2025-11"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"null", "\"\"", "\"2025-13\"", "\"2025-1\"", "\"0999-01\"", "\"12025-01\"", "\"2025-12-01\""})
    void rejectsAMalformedMonth(String month) throws Exception {
        expectRejected(FULL.replace("\"2025-12\"", month));
        expectRejected(FULL.replace("\"2026-02\"", month));
    }

    @ParameterizedTest
    @ValueSource(strings = {"\"\"", "\"  \"", "null", "\"\\u00a0\"", "\"\\u200b\"", "\"\\u0000\"", "\"A\\u0000\""})
    void rejectsANameThatCannotBeSeenOrStored(String name) throws Exception {
        for (String named : List.of(
                "\"Sample\"", "\"Owed\"", "\"Another reminder\"", "\"Checking\"", "\"Credit cards\"", "\"Gas\"")) {
            expectRejected(FULL.replace(named, name));
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "\"\"", "\"abc\"", "\"1.005\"", "\"1,000\"", "\"$5\"", "\" 5\"", "\".5\"", "\"5.\"", "\"1e3\"", "\"NaN\"",
            "\"10000000000000\""})
    void rejectsAnAmountThatIsNotExact(String amount) throws Exception {
        for (String replaced : List.of("\"-20.05\"", "\"0.00\"", "\"100.10\"", "\"300.30\"")) {
            expectRejected(FULL.replace(replaced, amount));
        }
    }

    @Test
    void rejectsANegativeTarget() throws Exception {
        expectRejected(FULL.replace("100.10", "-0.01"));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            // Two Buckets with the same name.
            "\"Gas\"|\"GROCERIES\"",
            // A second Assets Step, an unknown kind and none.
            "\"LIABILITIES\"|\"ASSETS\"",
            "\"NET_WORTH\"|\"BUDGET\"",
            "\"NET_WORTH\"|null",
            // Things that do not belong in a Step, or are missing.
            "\"viewed\": true|\"viewed\": null",
            "\"exported\": true|\"exported\": null",
            "\"NET_WORTH\"|\"NOTES\"",
            "\"SUMMARY\"|\"NOTES\"",
            "\"Two\\nlines\"|null",
            "\"Two\\nlines\"|\"A\\u0000\"",
            "\"ticked\": true|\"ticked\": null",
            "\"items\": []|\"items\": null",
            "\"items\": []|\"items\": [null]",
            "\"items\": []|\"items\": [{\"name\": \"Misplaced\", \"ticked\": false}]"})
    void rejectsAReviewThatDoesNotFitTogether(String part, String replacement) throws Exception {
        assertThat(FULL).contains(part);
        expectRejected(FULL.replace(part, replacement));
    }

    @ParameterizedTest
    @ValueSource(strings = {"steps", "assets", "liabilities", "buckets"})
    void rejectsAMissingList(String list) throws Exception {
        expectRejected(FULL.replace("\"" + list + "\":", "\"other\":"));
        expectRejected(FULL.replace("\"" + list + "\": [", "\"" + list + "\": [null, "));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "{}", "[]"})
    void rejectsAnEmptyBody(String body) throws Exception {
        expectRejected(body);
    }

    @ParameterizedTest
    @ValueSource(strings = {"abc", "1.5", "99999999999999999999"})
    void rejectsAMalformedId(String id) throws Exception {
        mvc.perform(get(REVIEW, id)).andExpect(status().isBadRequest());
        mvc.perform(put(REVIEW, id).contentType(MediaType.APPLICATION_JSON).content(FULL))
                .andExpect(status().isBadRequest());
        mvc.perform(delete(REVIEW, id)).andExpect(status().isBadRequest());
    }

    private void expectRejected(String body) throws Exception {
        int id = create(CHANGED);

        mvc.perform(post(REVIEWS).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest());
        mvc.perform(put(REVIEW, id).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest());

        mvc.perform(get(REVIEW, id)).andExpect(content().json(CHANGED));
        mvc.perform(delete(REVIEW, id)).andExpect(status().isNoContent());
        mvc.perform(get(REVIEWS)).andExpect(jsonPath("$", empty()));
    }

    private void expectNotFound(long id) throws Exception {
        mvc.perform(get(REVIEW, id)).andExpect(status().isNotFound());
        mvc.perform(put(REVIEW, id).contentType(MediaType.APPLICATION_JSON).content(CHANGED))
                .andExpect(status().isNotFound());
        mvc.perform(delete(REVIEW, id)).andExpect(status().isNotFound());
    }

    private void expectNoContents(long reviewId) {
        for (String table : List.of("step", "checklist_item", "asset", "liability", "bucket")) {
            assertThat(jdbc.sql("SELECT count(*) FROM " + table + " WHERE review_id = ?")
                    .param(reviewId)
                    .query(Long.class)
                    .single()).as(table).isZero();
        }
    }

    private int create(String body) throws Exception {
        String response = mvc.perform(post(REVIEWS).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(content().json(body))
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(response, "$.id");
    }

    private void update(int id, String body) throws Exception {
        mvc.perform(put(REVIEW, id).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isNoContent());
    }

    private long addUser() {
        return jdbc.sql("INSERT INTO site_user DEFAULT VALUES RETURNING id").query(Long.class).single();
    }
}
