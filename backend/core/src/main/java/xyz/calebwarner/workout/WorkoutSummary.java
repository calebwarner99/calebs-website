package xyz.calebwarner.workout;

/** A Workout as it appears in the list of Workouts. */
public record WorkoutSummary(long id, String name, long totalSeconds, boolean builtIn) {
}
