package xyz.calebwarner.finance;

/** A Review in the list of them, which starts with the most recently edited. A higher id was created later. */
public record ReviewSummaryResponse(long id, String name, String startMonth, String endMonth) {
}
