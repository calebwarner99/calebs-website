package xyz.calebwarner.workout;

import java.util.List;
import java.util.Optional;

/** The stored Workouts. */
public interface Workouts {

    List<WorkoutSummary> list();

    Optional<Workout> find(long id);
}
