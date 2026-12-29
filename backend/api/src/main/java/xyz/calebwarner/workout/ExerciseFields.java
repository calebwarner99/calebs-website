package xyz.calebwarner.workout;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import xyz.calebwarner.text.VisibleName;

public record ExerciseFields(@VisibleName String name, @NotNull @Positive Integer durationSeconds) {
}
