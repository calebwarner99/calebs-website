package xyz.calebwarner.finance;

import jakarta.validation.constraints.Pattern;
import xyz.calebwarner.text.VisibleName;

/** An Asset or a Liability. Amounts are text, because JavaScript's numbers can't hold every cent. */
public record BalanceFields(@VisibleName String name, @Pattern(regexp = AMOUNT_PATTERN) String amount) {

    /** Dollars, with cents if any. As many digits as the database holds. */
    static final String AMOUNT_PATTERN = "-?\\d{1,13}(\\.\\d{1,2})?";
}
