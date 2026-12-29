package xyz.calebwarner.workout;

import java.util.List;
import java.util.Optional;

/**
 * The stored Workouts: built-in ones, which everyone can read and nobody can change, and those of each user.
 * One that belongs to another user is treated as if it did not exist.
 */
public interface Workouts {

    /** The built-in Workouts, and those of the user. A null user has none. */
    List<WorkoutSummary> list(Long userId);

    /** A built-in Workout, or one of the user's. A null user has none. */
    Optional<Workout> find(Long userId, long id);

    /** Returns the id of the user's new Workout. */
    long create(long userId, Workout workout);

    /** Replaces the whole Workout. Returns whether the user has one to update. */
    boolean update(long userId, long id, Workout workout);

    /** Returns whether the user had one to delete. */
    boolean delete(long userId, long id);
}
