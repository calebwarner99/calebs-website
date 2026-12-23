package xyz.calebwarner.workout;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

class ExerciseTests {

    @Test
    void lastsAtLeastOneSecond() {
        assertThat(new Exercise("Plank", 1).durationSeconds()).isEqualTo(1);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "   "})
    void needsAName(String name) {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Exercise(name, 30))
                .withMessage("An Exercise needs a name");
    }

    @ParameterizedTest
    @ValueSource(ints = {0, -1})
    void rejectsADurationThatIsNotPositive(int durationSeconds) {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Exercise("Plank", durationSeconds))
                .withMessage("An Exercise must last longer than zero seconds");
    }
}
