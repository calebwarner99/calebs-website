package xyz.calebwarner.finance;

import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

class BalanceAndBucketTests {

    private static final BigDecimal FRACTION = new BigDecimal("1.005");

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "   "})
    void needAName(String name) {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Balance(name, null))
                .withMessage("An Asset or Liability needs a name");
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Bucket(name, null, null))
                .withMessage("A Bucket needs a name");
    }

    @ParameterizedTest
    @CsvSource({"5, 5.00", "0.1, 0.10", "-12.34, -12.34", "7.000, 7.00", "1E+3, 1000.00"})
    void keepAmountsToTheCent(BigDecimal amount, BigDecimal kept) {
        assertThat(new Balance("Savings", amount).amount()).isEqualTo(kept);
        assertThat(new Bucket("Gas", null, amount).actual()).isEqualTo(kept);
    }

    @Test
    void keepABlankAmountApartFromZero() {
        assertThat(new Balance("Savings", null).amount()).isNull();
        assertThat(new Bucket("Gas", null, null)).isNotEqualTo(new Bucket("Gas", BigDecimal.ZERO, BigDecimal.ZERO));
    }

    @Test
    void neverRoundAnAmount() {
        String message = "An amount can't have fractions of a cent";
        assertThatIllegalArgumentException().isThrownBy(() -> new Balance("Savings", FRACTION)).withMessage(message);
        assertThatIllegalArgumentException().isThrownBy(() -> new Bucket("Gas", FRACTION, null)).withMessage(message);
        assertThatIllegalArgumentException().isThrownBy(() -> new Bucket("Gas", null, FRACTION)).withMessage(message);
    }

    @Test
    void takeATargetOfZeroOrMore() {
        assertThat(new Bucket("Gas", BigDecimal.ZERO, null).target()).isEqualTo(new BigDecimal("0.00"));
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Bucket("Gas", new BigDecimal("-0.01"), null))
                .withMessage("A Target can't be negative");
    }
}
