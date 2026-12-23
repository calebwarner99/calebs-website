package xyz.calebwarner.workout;

/** One named, timed item in a Workout. A rest is an ordinary Exercise. */
public record Exercise(String name, int durationSeconds) {

    public Exercise {
        if (name == null || name.isBlank()) {
            throw new IllegalArgumentException("An Exercise needs a name");
        }
        if (durationSeconds <= 0) {
            throw new IllegalArgumentException("An Exercise must last longer than zero seconds");
        }
    }
}
