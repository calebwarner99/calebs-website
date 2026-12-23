package xyz.calebwarner.workout;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

class WorkoutTests {

    private static final Exercise PLANK = new Exercise("Plank", 30);

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "   "})
    void needsAName(String name) {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Workout(1, name, List.of(PLANK)))
                .withMessage("A Workout needs a name");
    }

    @ParameterizedTest
    @NullAndEmptySource
    void needsAtLeastOneExercise(List<Exercise> exercises) {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Workout(1, "Abs", exercises))
                .withMessage("A Workout needs at least one Exercise");
    }

    @Test
    void keepsItsOwnCopyOfTheExercises() {
        List<Exercise> exercises = new ArrayList<>(List.of(PLANK));
        Workout workout = new Workout(1, "Abs", exercises);

        exercises.clear();

        assertThat(workout.exercises()).containsExactly(PLANK);
    }
}
