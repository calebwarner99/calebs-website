package xyz.calebwarner.finance;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import xyz.calebwarner.text.StorableText;
import xyz.calebwarner.text.VisibleName;

import java.util.List;

/**
 * A Step of any kind: ASSETS, LIABILITIES, NET_WORTH, BUCKETS, CHECKLIST, NOTES or SUMMARY. What does not
 * apply to its kind is blank, false or empty, but not missing.
 */
public record StepFields(
        @NotNull String kind,
        @VisibleName String title,
        @StorableText String notes,
        @NotNull Boolean viewed,
        @NotNull Boolean exported,
        @NotNull List<@NotNull @Valid ChecklistItemFields> items) {
}
