package xyz.calebwarner.workout;

import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Optional;

@Component
class JdbcWorkouts implements Workouts {

    private final WorkoutRowRepository rows;

    JdbcWorkouts(WorkoutRowRepository rows) {
        this.rows = rows;
    }

    @Override
    public List<WorkoutSummary> list() {
        return rows.findSummaries();
    }

    @Override
    public Optional<Workout> find(long id) {
        return rows.findById(id).map(row -> new Workout(
                row.id(),
                row.name(),
                row.exercises().stream()
                        .map(exercise -> new Exercise(exercise.name(), exercise.durationSeconds()))
                        .toList()));
    }
}
