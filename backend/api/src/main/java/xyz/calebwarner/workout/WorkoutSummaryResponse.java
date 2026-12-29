package xyz.calebwarner.workout;

public record WorkoutSummaryResponse(long id, String name, long totalSeconds, boolean builtIn) {
}
