package xyz.calebwarner.finance;

import java.math.BigDecimal;

/**
 * A spending category. The Target is per month and the Actual is for all the months of the Review. Either is
 * null while it is blank.
 */
public record Bucket(String name, BigDecimal target, BigDecimal actual) {

    public Bucket {
        if (name == null || name.isBlank()) {
            throw new IllegalArgumentException("A Bucket needs a name");
        }
        if (target != null && target.signum() < 0) {
            throw new IllegalArgumentException("A Target can't be negative");
        }
        target = Amounts.inCents(target);
        actual = Amounts.inCents(actual);
    }
}
