package xyz.calebwarner.finance;

import java.math.BigDecimal;

/** An Asset or a Liability. Its amount can be negative, and is null while it is blank. */
public record Balance(String name, BigDecimal amount) {

    public Balance {
        if (name == null || name.isBlank()) {
            throw new IllegalArgumentException("An Asset or Liability needs a name");
        }
        amount = Amounts.inCents(amount);
    }
}
