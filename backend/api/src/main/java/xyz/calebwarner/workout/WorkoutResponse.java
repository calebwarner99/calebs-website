package xyz.calebwarner.workout;

import java.util.List;

public record WorkoutResponse(long id, String name, List<ExerciseResponse> exercises) {
}
