package xyz.calebwarner.finance;

import jakarta.validation.constraints.Pattern;
import xyz.calebwarner.text.VisibleName;

/** The Target is per month. The Actual is for all the months of the Review. */
public record BucketFields(
        @VisibleName String name,
        @Pattern(regexp = BalanceFields.AMOUNT_PATTERN) String target,
        @Pattern(regexp = BalanceFields.AMOUNT_PATTERN) String actual) {
}
