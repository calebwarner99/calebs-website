package xyz.calebwarner.finance;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

class StepTests {

    private static final List<ChecklistItem> ITEMS = List.of(new ChecklistItem("Sample reminder", true));

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "   "})
    void needsATitleAndItsItemsNames(String text) {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Step(StepKind.NOTES, text, "", false, false, List.of()))
                .withMessage("A Step needs a title");
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new ChecklistItem(text, false))
                .withMessage("A Checklist item needs a name");
    }

    @ParameterizedTest
    @EnumSource
    void holdsOnlyWhatItsKindShows(StepKind kind) {
        expect(kind == StepKind.NOTES, "Only Notes have text",
                () -> new Step(kind, "Title", "Text", false, false, List.of()));
        expect(kind == StepKind.NET_WORTH, "Only Net Worth is marked as viewed",
                () -> new Step(kind, "Title", "", true, false, List.of()));
        expect(kind == StepKind.SUMMARY, "Only Summary is marked as exported",
                () -> new Step(kind, "Title", "", false, true, List.of()));
        expect(kind == StepKind.CHECKLIST, "Only a Checklist has items",
                () -> new Step(kind, "Title", "", false, false, ITEMS));
    }

    private static void expect(boolean allowed, String message, Runnable create) {
        if (allowed) {
            create.run();
        } else {
            assertThatIllegalArgumentException().isThrownBy(create::run).withMessage(message);
        }
    }

    @Test
    void keepsItsOwnCopyOfTheItems() {
        List<ChecklistItem> items = new ArrayList<>(ITEMS);
        Step step = new Step(StepKind.CHECKLIST, "Checklist", "", false, false, items);

        items.clear();

        assertThat(step.items()).isEqualTo(ITEMS);
    }
}
