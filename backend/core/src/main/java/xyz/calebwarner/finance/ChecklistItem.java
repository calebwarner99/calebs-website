package xyz.calebwarner.finance;

/** One reminder in a Checklist. */
public record ChecklistItem(String name, boolean ticked) {

    public ChecklistItem {
        if (name == null || name.isBlank()) {
            throw new IllegalArgumentException("A Checklist item needs a name");
        }
    }
}
