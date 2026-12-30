package xyz.calebwarner.finance;

import java.util.List;

public record ReviewResponse(
        long id,
        String name,
        String startMonth,
        String endMonth,
        List<StepFields> steps,
        List<BalanceFields> assets,
        List<BalanceFields> liabilities,
        List<BucketFields> buckets) {
}
