package xyz.calebwarner.finance;

/** A Step without its Checklist items, which are rows of their own. */
record StepRow(int position, StepKind kind, String title, String notes, boolean viewed, boolean exported) {
}
