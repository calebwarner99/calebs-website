package xyz.calebwarner.finance;

import java.time.YearMonth;

/** A Review as it appears in the list of them. */
public record ReviewSummary(long id, String name, YearMonth startMonth, YearMonth endMonth) {
}
