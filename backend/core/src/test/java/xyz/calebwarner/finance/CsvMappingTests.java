package xyz.calebwarner.finance;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

class CsvMappingTests {

    @Test
    void isForANameInAnyCaseButKeepsThatOfTheBucket() {
        assertThat(new CsvMapping("Dining OUT", "Eating Out")).isEqualTo(new CsvMapping("dining out", "Eating Out"));
        assertThat(new CsvMapping("Dining OUT", "Eating Out").csvName()).isEqualTo("dining out");
        assertThat(new CsvMapping("a", "Gas")).isNotEqualTo(new CsvMapping("a", "GAS"));
    }

    @Test
    void canIgnoreAName() {
        assertThat(new CsvMapping("transfers", null).bucket()).isNull();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "  "})
    void needsTheNameInTheCsv(String name) {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new CsvMapping(name, "Gas"))
                .withMessage("A CSV mapping needs the name in the CSV");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "  "})
    void rejectsABlankBucket(String bucket) {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new CsvMapping("gas", bucket))
                .withMessage("A CSV mapping can't have a blank Bucket");
    }
}
