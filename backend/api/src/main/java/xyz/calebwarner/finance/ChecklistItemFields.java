package xyz.calebwarner.finance;

import jakarta.validation.constraints.NotNull;
import xyz.calebwarner.text.VisibleName;

public record ChecklistItemFields(@VisibleName String name, @NotNull Boolean ticked) {
}
