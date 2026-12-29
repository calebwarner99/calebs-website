package xyz.calebwarner.workout;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;

/** Written as SQL, because a repository's own queries would find and save by id without checking the user. */
@Component
class JdbcWorkouts implements Workouts {

    private final JdbcClient jdbc;

    JdbcWorkouts(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<WorkoutSummary> list(Long userId) {
        return jdbc.sql("""
                        SELECT w.id, w.name, sum(e.duration_seconds) AS total_seconds, w.user_id IS NULL AS built_in
                        FROM workout w
                        JOIN exercise e ON e.workout_id = w.id
                        WHERE w.user_id IS NULL OR w.user_id = :userId
                        GROUP BY w.id
                        ORDER BY w.name, w.id
                        """)
                .param("userId", userId)
                .query(WorkoutSummary.class)
                .list();
    }

    /** One statement, so that a Workout being saved meanwhile is read either as it was or as it will be. */
    @Override
    public Optional<Workout> find(Long userId, long id) {
        List<WorkoutRow> rows = jdbc.sql("""
                        SELECT w.name AS workout_name, e.name, e.duration_seconds
                        FROM workout w
                        JOIN exercise e ON e.workout_id = w.id
                        WHERE w.id = :id AND (w.user_id IS NULL OR w.user_id = :userId)
                        ORDER BY e.position
                        """)
                .param("id", id)
                .param("userId", userId)
                .query(WorkoutRow.class)
                .list();
        return rows.stream().findFirst().map(first -> new Workout(
                first.workoutName(),
                rows.stream().map(row -> new Exercise(row.name(), row.durationSeconds())).toList()));
    }

    @Override
    @Transactional
    public long create(long userId, Workout workout) {
        long id = jdbc.sql("INSERT INTO workout (user_id, name) VALUES (:userId, :name) RETURNING id")
                .param("userId", userId)
                .param("name", workout.name())
                .query(Long.class)
                .single();
        addExercises(userId, id, workout.exercises());
        return id;
    }

    @Override
    @Transactional
    public boolean update(long userId, long id, Workout workout) {
        // First, as it also makes another update of the same Workout wait for this one.
        int updated = jdbc.sql("UPDATE workout SET name = :name WHERE id = :id AND user_id = :userId")
                .param("name", workout.name())
                .param("id", id)
                .param("userId", userId)
                .update();
        if (updated == 0) {
            return false;
        }
        jdbc.sql("""
                        DELETE FROM exercise e USING workout w
                        WHERE e.workout_id = w.id AND w.id = :id AND w.user_id = :userId
                        """)
                .param("id", id)
                .param("userId", userId)
                .update();
        addExercises(userId, id, workout.exercises());
        return true;
    }

    @Override
    public boolean delete(long userId, long id) {
        return jdbc.sql("DELETE FROM workout WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .update() > 0;
    }

    private void addExercises(long userId, long id, List<Exercise> exercises) {
        jdbc.sql("""
                        INSERT INTO exercise (workout_id, position, name, duration_seconds)
                        SELECT w.id, e.number - 1, e.name, e.duration_seconds
                        FROM workout w,
                             unnest(CAST(:names AS text[]), CAST(:durations AS integer[]))
                                 WITH ORDINALITY AS e (name, duration_seconds, number)
                        WHERE w.id = :id AND w.user_id = :userId
                        """)
                .param("names", exercises.stream().map(Exercise::name).toArray(String[]::new))
                .param("durations", exercises.stream().map(Exercise::durationSeconds).toArray(Integer[]::new))
                .param("id", id)
                .param("userId", userId)
                .update();
    }
}
