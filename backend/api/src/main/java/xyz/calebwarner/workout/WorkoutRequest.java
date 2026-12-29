package xyz.calebwarner.workout;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import xyz.calebwarner.text.VisibleName;

import java.util.List;

/** A whole Workout. Its Exercises are in the order they are done. */
public record WorkoutRequest(
        @VisibleName String name,
        @NotEmpty List<@NotNull @Valid ExerciseFields> exercises) {
}
