package xyz.calebwarner.finance;

import java.time.LocalDate;
import java.time.YearMonth;

/** A Review without its contents. Its months are stored as their first days. */
record ReviewRow(long id, String name, LocalDate startMonth, LocalDate endMonth) {

    ReviewSummary toSummary() {
        return new ReviewSummary(id, name, YearMonth.from(startMonth), YearMonth.from(endMonth));
    }
}
