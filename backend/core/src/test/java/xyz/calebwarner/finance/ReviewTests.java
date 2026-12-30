package xyz.calebwarner.finance;

import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.EnumSource.Mode;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

class ReviewTests {

    private static final YearMonth JANUARY = YearMonth.of(2026, 1);
    private static final List<Step> ALL_STEPS =
            List.of(step(StepKind.ASSETS), step(StepKind.LIABILITIES), step(StepKind.BUCKETS));
    private static final List<Balance> BALANCES = List.of(new Balance("Sample", null));
    private static final List<Bucket> BUCKETS = List.of(new Bucket("Gas", null, null));

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "   "})
    void needsAName(String name) {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Review(name, JANUARY, JANUARY, List.of(), List.of(), List.of(), List.of()))
                .withMessage("A Review needs a name");
    }

    @Test
    void endsInTheMonthItStartsOrLater() {
        assertThat(review(JANUARY, JANUARY).endMonth()).isEqualTo(JANUARY);
        assertThat(review(JANUARY, JANUARY.plusYears(1)).startMonth()).isEqualTo(JANUARY);
        assertThatIllegalArgumentException()
                .isThrownBy(() -> review(JANUARY, JANUARY.minusMonths(1)))
                .withMessage("A Review can't end before it starts");
    }

    @ParameterizedTest
    @EnumSource(names = {"CHECKLIST", "NOTES"})
    void canHaveSeveralChecklistsAndNotes(StepKind kind) {
        List<Step> steps = List.of(step(kind), step(StepKind.SUMMARY), step(kind));

        assertThat(withSteps(steps).steps()).isEqualTo(steps);
    }

    @ParameterizedTest
    @EnumSource(names = {"CHECKLIST", "NOTES"}, mode = Mode.EXCLUDE)
    void hasAnyOtherStepAtMostOnce(StepKind kind) {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> withSteps(List.of(step(kind), step(StepKind.NOTES), step(kind))))
                .withMessage("Only Checklist and Notes can appear more than once");
    }

    @Test
    void holdsNothingThatNoStepShows() {
        expectMissing(StepKind.ASSETS, BALANCES, List.of(), List.of());
        expectMissing(StepKind.LIABILITIES, List.of(), BALANCES, List.of());
        expectMissing(StepKind.BUCKETS, List.of(), List.of(), BUCKETS);
    }

    private static void expectMissing(
            StepKind kind, List<Balance> assets, List<Balance> liabilities, List<Bucket> buckets) {
        List<Step> others = ALL_STEPS.stream().filter(step -> step.kind() != kind).toList();
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Review("Sample", JANUARY, JANUARY, others, assets, liabilities, buckets))
                .withMessage("The Step for some contents is missing: " + kind);
    }

    @Test
    void tellsBucketsApartByNameIgnoringCase() {
        List<Bucket> buckets = List.of(new Bucket("Gas", null, null), new Bucket("GAS", null, null));
        assertThatIllegalArgumentException()
                .isThrownBy(() -> new Review("Sample", JANUARY, JANUARY, ALL_STEPS, BALANCES, BALANCES, buckets))
                .withMessage("Two Buckets can't have the same name");
    }

    @Test
    void keepsItsOwnCopyOfItsLists() {
        List<Step> steps = new ArrayList<>(ALL_STEPS);
        List<Balance> assets = new ArrayList<>(BALANCES);
        List<Balance> liabilities = new ArrayList<>(BALANCES);
        List<Bucket> buckets = new ArrayList<>(BUCKETS);
        Review review = new Review("Sample", JANUARY, JANUARY, steps, assets, liabilities, buckets);

        List.of(steps, assets, liabilities, buckets).forEach(List::clear);

        assertThat(review)
                .isEqualTo(new Review("Sample", JANUARY, JANUARY, ALL_STEPS, BALANCES, BALANCES, BUCKETS));
    }

    private static Review review(YearMonth start, YearMonth end) {
        return new Review("Sample", start, end, List.of(), List.of(), List.of(), List.of());
    }

    private static Review withSteps(List<Step> steps) {
        return new Review("Sample", JANUARY, JANUARY, steps, List.of(), List.of(), List.of());
    }

    private static Step step(StepKind kind) {
        return new Step(kind, "Title", "", false, false, List.of());
    }
}
