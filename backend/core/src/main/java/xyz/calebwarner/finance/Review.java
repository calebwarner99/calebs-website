package xyz.calebwarner.finance;

import java.time.YearMonth;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** One pass through Finance Review, for a range of months. Its lists are in the order they are shown. */
public record Review(
        String name,
        YearMonth startMonth,
        YearMonth endMonth,
        List<Step> steps,
        List<Balance> assets,
        List<Balance> liabilities,
        List<Bucket> buckets) {

    public Review {
        if (name == null || name.isBlank()) {
            throw new IllegalArgumentException("A Review needs a name");
        }
        if (endMonth.isBefore(startMonth)) {
            throw new IllegalArgumentException("A Review can't end before it starts");
        }
        Set<StepKind> kinds = EnumSet.noneOf(StepKind.class);
        for (Step step : steps) {
            if (!kinds.add(step.kind()) && !step.kind().isRepeatable()) {
                throw new IllegalArgumentException("Only Checklist and Notes can appear more than once");
            }
        }
        requireStep(kinds, StepKind.ASSETS, assets);
        requireStep(kinds, StepKind.LIABILITIES, liabilities);
        requireStep(kinds, StepKind.BUCKETS, buckets);
        Set<String> bucketNames = new HashSet<>();
        for (Bucket bucket : buckets) {
            if (!bucketNames.add(bucket.name().toLowerCase(Locale.ROOT))) {
                throw new IllegalArgumentException("Two Buckets can't have the same name");
            }
        }
        steps = List.copyOf(steps);
        assets = List.copyOf(assets);
        liabilities = List.copyOf(liabilities);
        buckets = List.copyOf(buckets);
    }

    /** Otherwise the Review would hold data that nothing shows. */
    private static void requireStep(Set<StepKind> kinds, StepKind kind, List<?> contents) {
        if (!contents.isEmpty() && !kinds.contains(kind)) {
            throw new IllegalArgumentException("The Step for some contents is missing: " + kind);
        }
    }
}
