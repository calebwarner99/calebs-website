package xyz.calebwarner.workout;

import java.util.List;

/** An ordered list of Exercises done in one sitting. */
public record Workout(long id, String name, List<Exercise> exercises) {

    public Workout {
        if (name == null || name.isBlank()) {
            throw new IllegalArgumentException("A Workout needs a name");
        }
        if (exercises == null || exercises.isEmpty()) {
            throw new IllegalArgumentException("A Workout needs at least one Exercise");
        }
        exercises = List.copyOf(exercises);
    }
}
