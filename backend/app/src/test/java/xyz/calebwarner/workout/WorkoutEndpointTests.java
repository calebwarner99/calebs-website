package xyz.calebwarner.workout;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import xyz.calebwarner.TestDatabase;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.is;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestDatabase.class)
class WorkoutEndpointTests {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private Workouts workouts;

    @Test
    void listsTheSeededWorkout() throws Exception {
        mvc.perform(get("/workout/workouts"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[*].name", contains("Abs")))
                .andExpect(jsonPath("$[0].id").isNumber())
                .andExpect(jsonPath("$[0].totalSeconds").value(600))
                .andExpect(jsonPath("$[0].builtIn").value(true))
                .andExpect(jsonPath("$[0].exercises").doesNotExist());
    }

    @Test
    @Transactional
    void showsNobodyTheWorkoutsOfAUser() throws Exception {
        long user = jdbc.sql("INSERT INTO site_user DEFAULT VALUES RETURNING id").query(Long.class).single();
        long id = workouts.create(user, new Workout("Not yours", List.of(new Exercise("Squat", 30))));

        mvc.perform(get("/workout/workouts")).andExpect(jsonPath("$[*].name", contains("Abs")));
        mvc.perform(get("/workout/workouts/{id}", id)).andExpect(status().isNotFound());
    }

    @Test
    void returnsTheExercisesOfAWorkoutInOrder() throws Exception {
        String list = mvc.perform(get("/workout/workouts")).andReturn().getResponse().getContentAsString();
        int id = JsonPath.read(list, "$[0].id");

        mvc.perform(get("/workout/workouts/{id}", id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id", is(id)))
                .andExpect(jsonPath("$.name", is("Abs")))
                .andExpect(jsonPath("$.exercises[*].name", contains(
                        "Crunch", "Crunch w/ Knee Lift", "Bicycle Crunch", "Toe Reach Crunch",
                        "Crunch w/ Leg Lift", "Reach Out - Tuck In", "Roll In", "Bicycle Crunch",
                        "Oblique Crunch - Right", "Oblique Crunch - Left", "Sitting Crunch",
                        "Sitting Oblique Crunch - Right", "Sitting Oblique Crunch - Left", "Jack Knife",
                        "Starfish Crunch", "Reach Out - Tuck In", "Starfish to Jack Knife", "Roll In",
                        "Hold", "Plank")))
                .andExpect(jsonPath("$.exercises[*].durationSeconds", everyItem(is(30))));
    }

    @Test
    void returnsNotFoundForAnUnknownWorkout() throws Exception {
        mvc.perform(get("/workout/workouts/{id}", 999_999))
                .andExpect(status().isNotFound());
    }
    @Test
    @Transactional
    void ordersExercisesByPosition() throws Exception {
        long id = addWorkout("Legs");
        addExercise(id, 7, "Lunge", 45);
        addExercise(id, 1, "Squat", 30);
        addExercise(id, 3, "Rest", 10);

        mvc.perform(get("/workout/workouts/{id}", id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.exercises[*].name", contains("Squat", "Rest", "Lunge")))
                .andExpect(jsonPath("$.exercises[*].durationSeconds", contains(30, 10, 45)));
    }

    @Test
    @Transactional
    void databaseRejectsADurationThatIsNotPositive() {
        long id = addWorkout("Legs");

        assertThatThrownBy(() -> addExercise(id, 0, "Squat", 0))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @Transactional
    void databaseRejectsTwoExercisesInOnePosition() {
        long id = addWorkout("Legs");
        addExercise(id, 0, "Squat", 30);

        assertThatThrownBy(() -> addExercise(id, 0, "Lunge", 30))
                .isInstanceOf(DuplicateKeyException.class);
    }

    private long addWorkout(String name) {
        return jdbc.sql("INSERT INTO workout (name) VALUES (?) RETURNING id")
                .param(name)
                .query(Long.class)
                .single();
    }

    private void addExercise(long workoutId, int position, String name, int durationSeconds) {
        jdbc.sql("INSERT INTO exercise (workout_id, position, name, duration_seconds) VALUES (?, ?, ?, ?)")
                .params(workoutId, position, name, durationSeconds)
                .update();
    }
}
