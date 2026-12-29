package xyz.calebwarner.finance;

import java.util.List;

/** One screen of a Review. What does not apply to its kind is blank, false or empty. */
public record Step(
        StepKind kind, String title, String notes, boolean viewed, boolean exported, List<ChecklistItem> items) {

    public Step {
        if (title == null || title.isBlank()) {
            throw new IllegalArgumentException("A Step needs a title");
        }
        if (kind != StepKind.NOTES && !notes.isEmpty()) {
            throw new IllegalArgumentException("Only Notes have text");
        }
        if (kind != StepKind.NET_WORTH && viewed) {
            throw new IllegalArgumentException("Only Net Worth is marked as viewed");
        }
        if (kind != StepKind.SUMMARY && exported) {
            throw new IllegalArgumentException("Only Summary is marked as exported");
        }
        if (kind != StepKind.CHECKLIST && !items.isEmpty()) {
            throw new IllegalArgumentException("Only a Checklist has items");
        }
        items = List.copyOf(items);
    }
}
