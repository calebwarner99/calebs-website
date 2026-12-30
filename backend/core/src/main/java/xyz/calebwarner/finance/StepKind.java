package xyz.calebwarner.finance;

/** What a Step shows. The Assets, Liabilities and Buckets themselves belong to the Review. */
public enum StepKind {
    ASSETS,
    LIABILITIES,
    NET_WORTH,
    BUCKETS,
    CHECKLIST,
    NOTES,
    SUMMARY;

    /** Whether a Review can have several. */
    boolean isRepeatable() {
        return this == CHECKLIST || this == NOTES;
    }
}
