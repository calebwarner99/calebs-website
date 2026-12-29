package xyz.calebwarner.workout;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import xyz.calebwarner.CurrentUser;
import xyz.calebwarner.TestDatabase;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.contains;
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
class MyWorkoutEndpointTests {

    private static final String WORKOUTS = "/workout/workouts";
    private static final String WORKOUT = "/workout/workouts/{id}";
    private static final String MY_WORKOUTS = "/workout/my-workouts";
    private static final String MY_WORKOUT = "/workout/my-workouts/{id}";

    private static final String LEGS = """
            {
              "name": "Legs",
              "exercises": [
                {"name": "Squat", "durationSeconds": 30},
                {"name": "Rest", "durationSeconds": 10},
                {"name": "Squat", "durationSeconds": 30},
                {"name": "Lunge", "durationSeconds": 45}
              ]
            }
            """;

    private static final String CHANGED = """
            {
              "name": "Changed",
              "exercises": [
                {"name": "Lunge", "durationSeconds": 20},
                {"name": "Squat", "durationSeconds": 1}
              ]
            }
            """;

    private static final Workout ANOTHER_USERS = new Workout("Not yours", List.of(new Exercise("Plank", 30)));

    /** The database refuses its second Exercise, once the rest of it is written. */
    private static final Workout UNSTORABLE =
            new Workout("Unstorable", List.of(new Exercise("Plank", 30), new Exercise("Null \0 character", 30)));

    @Autowired
    private MockMvc mvc;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private Workouts workouts;

    @Autowired
    private CurrentUser user;

    @Test
    void savesAWorkoutAndReturnsIt() throws Exception {
        int id = create(LEGS);

        mvc.perform(get(WORKOUT, id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.name").value("Legs"))
                .andExpect(jsonPath("$.exercises[*].name", contains("Squat", "Rest", "Squat", "Lunge")))
                .andExpect(jsonPath("$.exercises[*].durationSeconds", contains(30, 10, 30, 45)));
    }

    @Test
    void listsBuiltInWorkoutsAndTheUsersOwn() throws Exception {
        create(LEGS);
        create(CHANGED);

        mvc.perform(get(WORKOUTS))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[*].name", contains("Abs", "Changed", "Legs")))
                .andExpect(jsonPath("$[*].totalSeconds", contains(600, 21, 115)))
                .andExpect(jsonPath("$[*].builtIn", contains(true, false, false)));
    }

    @Test
    void replacesOnlyThatWorkout() throws Exception {
        int id = create(LEGS);
        int untouched = create(LEGS);

        mvc.perform(put(MY_WORKOUT, id).contentType(MediaType.APPLICATION_JSON).content(CHANGED))
                .andExpect(status().isNoContent());

        mvc.perform(get(WORKOUT, id))
                .andExpect(jsonPath("$.name").value("Changed"))
                .andExpect(jsonPath("$.exercises[*].name", contains("Lunge", "Squat")))
                .andExpect(jsonPath("$.exercises[*].durationSeconds", contains(20, 1)));
        mvc.perform(get(WORKOUT, untouched)).andExpect(content().json(LEGS));
    }

    @Test
    void deletesOnlyThatWorkout() throws Exception {
        int id = create(LEGS);
        int untouched = create(LEGS);

        mvc.perform(delete(MY_WORKOUT, id)).andExpect(status().isNoContent());

        mvc.perform(get(WORKOUT, id)).andExpect(status().isNotFound());
        mvc.perform(get(WORKOUT, untouched)).andExpect(content().json(LEGS));
        assertThat(countExercises(id)).isZero();
    }

    @Test
    void returnsNotFoundForAnUnknownWorkout() throws Exception {
        expectNoWrites(999_999);
    }

    @Test
    void nobodyCanChangeABuiltInWorkout() throws Exception {
        long id = jdbc.sql("SELECT id FROM workout WHERE name = 'Abs'").query(Long.class).single();

        expectNoWrites(id);

        mvc.perform(get(WORKOUT, id))
                .andExpect(jsonPath("$.name").value("Abs"))
                .andExpect(jsonPath("$.exercises.length()").value(20));
    }

    @Test
    void hidesTheWorkoutsOfAnotherUser() throws Exception {
        long otherUser = addUser();
        long id = workouts.create(otherUser, ANOTHER_USERS);

        mvc.perform(get(WORKOUT, id)).andExpect(status().isNotFound());
        mvc.perform(get(WORKOUTS)).andExpect(jsonPath("$[*].name", contains("Abs")));
        expectNoWrites(id);

        assertThat(workouts.find(otherUser, id)).contains(ANOTHER_USERS);
    }

    @Test
    void deletingAUserDeletesTheirWorkoutsOnly() throws Exception {
        create(LEGS);
        long otherUser = addUser();
        long id = workouts.create(otherUser, ANOTHER_USERS);

        jdbc.sql("DELETE FROM site_user WHERE id = ?").param(otherUser).update();

        assertThat(jdbc.sql("SELECT name FROM workout ORDER BY name").query(String.class).list())
                .containsExactly("Abs", "Legs");
        assertThat(countExercises(id)).isZero();
    }

    /** Without the transaction around each test, which would hide a missing one. */
    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void savesAWholeWorkoutOrNothing() {
        Workout before = new Workout("Before", List.of(new Exercise("Squat", 30)));
        long id = workouts.create(user.id(), before);
        try {
            assertThatThrownBy(() -> workouts.create(user.id(), UNSTORABLE))
                    .isInstanceOf(DataIntegrityViolationException.class);
            assertThatThrownBy(() -> workouts.update(user.id(), id, UNSTORABLE))
                    .isInstanceOf(DataIntegrityViolationException.class);

            assertThat(workouts.list(user.id())).extracting(WorkoutSummary::name).containsExactly("Abs", "Before");
            assertThat(workouts.find(user.id(), id)).contains(before);
        } finally {
            workouts.delete(user.id(), id);
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "",
            "{}",
            "{\"name\": \"No Exercises\"}",
            "{\"name\": \"No Exercises\", \"exercises\": []}",
            "{\"name\": \"Null Exercise\", \"exercises\": [null]}",
            "{\"name\": \"Empty Exercise\", \"exercises\": [{}]}"})
    void rejectsAnIncompleteWorkout(String body) throws Exception {
        expectRejected(body);
    }

    @ParameterizedTest
    @ValueSource(strings = {"\"\"", "\"  \"", "null", "\"\\u00a0\"", "\"\\u200b\"", "\"\\u0000\"", "\"A\\u0000\""})
    void rejectsAWorkoutOrExerciseWithoutAUsableName(String name) throws Exception {
        expectRejected(LEGS.replace("\"Legs\"", name));
        expectRejected(LEGS.replace("\"Lunge\"", name));
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "-1", "null", "1.5", "2147483648", "\"\"", "\"abc\""})
    void rejectsADurationThatIsNotAWholeNumberAboveZero(String duration) throws Exception {
        expectRejected(LEGS.replace("45", duration));
    }

    @Test
    void addsUpTheLongestDurations() throws Exception {
        create(LEGS.replace("30", "2147483647"));

        mvc.perform(get(WORKOUTS)).andExpect(jsonPath("$[1].totalSeconds").value(4_294_967_349L));
    }

    @ParameterizedTest
    @ValueSource(strings = {"abc", "1.5", "99999999999999999999"})
    void rejectsAMalformedId(String id) throws Exception {
        mvc.perform(get(WORKOUT, id)).andExpect(status().isBadRequest());
        mvc.perform(put(MY_WORKOUT, id).contentType(MediaType.APPLICATION_JSON).content(LEGS))
                .andExpect(status().isBadRequest());
        mvc.perform(delete(MY_WORKOUT, id)).andExpect(status().isBadRequest());
    }

    private void expectRejected(String body) throws Exception {
        int id = create(LEGS);

        mvc.perform(post(MY_WORKOUTS).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest());
        mvc.perform(put(MY_WORKOUT, id).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest());

        mvc.perform(get(WORKOUT, id)).andExpect(content().json(LEGS));
        mvc.perform(delete(MY_WORKOUT, id)).andExpect(status().isNoContent());
        mvc.perform(get(WORKOUTS)).andExpect(jsonPath("$[*].name", contains("Abs")));
    }

    private void expectNoWrites(long id) throws Exception {
        mvc.perform(put(MY_WORKOUT, id).contentType(MediaType.APPLICATION_JSON).content(CHANGED))
                .andExpect(status().isNotFound());
        mvc.perform(delete(MY_WORKOUT, id)).andExpect(status().isNotFound());
    }

    private int create(String body) throws Exception {
        String response = mvc.perform(post(MY_WORKOUTS).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(content().json(body))
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(response, "$.id");
    }

    private long countExercises(long workoutId) {
        return jdbc.sql("SELECT count(*) FROM exercise WHERE workout_id = ?")
                .param(workoutId)
                .query(Long.class)
                .single();
    }

    private long addUser() {
        return jdbc.sql("INSERT INTO site_user DEFAULT VALUES RETURNING id").query(Long.class).single();
    }
}
