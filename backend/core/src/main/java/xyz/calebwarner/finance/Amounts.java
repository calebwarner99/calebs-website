package xyz.calebwarner.finance;

import java.math.BigDecimal;

final class Amounts {

    private Amounts() {
    }

    /** The same amount with two decimals, or null if it is blank. Never rounds. */
    static BigDecimal inCents(BigDecimal amount) {
        if (amount == null) {
            return null;
        }
        if (amount.stripTrailingZeros().scale() > 2) {
            throw new IllegalArgumentException("An amount can't have fractions of a cent");
        }
        return amount.setScale(2);
    }
}
