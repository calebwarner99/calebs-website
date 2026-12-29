package xyz.calebwarner.finance;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import xyz.calebwarner.text.VisibleName;

import java.util.List;

/** A whole Review, with everything in the order it is shown. Months are like 2026-01. */
public record ReviewRequest(
        @VisibleName String name,
        @NotNull @Pattern(regexp = MONTH) String startMonth,
        @NotNull @Pattern(regexp = MONTH) String endMonth,
        @NotNull List<@NotNull @Valid StepFields> steps,
        @NotNull List<@NotNull @Valid BalanceFields> assets,
        @NotNull List<@NotNull @Valid BalanceFields> liabilities,
        @NotNull List<@NotNull @Valid BucketFields> buckets) {

    /** Years have four digits. */
    static final String MONTH = "[1-9]\\d{3}-(0[1-9]|1[0-2])";
}
