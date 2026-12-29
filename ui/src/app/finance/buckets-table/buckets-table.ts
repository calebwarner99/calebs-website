import { Component, computed, input, output } from '@angular/core';
import { AmountField } from '../amount-field/amount-field';
import { formatRounded, inCents } from '../amounts';
import { OpenReview } from '../entries';
import { MonthRange } from '../months';
import { AmountEntry, reviewTarget, statusOf } from '../reviews';

const show = (cents: bigint | undefined) => (cents === undefined ? '—' : formatRounded(cents));

/** Compares each Bucket's Actual to its Target. The Actuals can be typed, unless it is `readonly`. */
@Component({
  imports: [AmountField],
  selector: 'app-buckets-table',
  styleUrl: './buckets-table.scss',
  templateUrl: './buckets-table.html',
})
export class BucketsTable {
  readonly buckets = input.required<OpenReview['buckets']>();
  readonly months = input.required<MonthRange>();
  readonly readonly = input(false);
  /** Not the whole list: until the next rendering the one here lacks what was just typed elsewhere. */
  readonly changed = output<{ key: number; entry: AmountEntry }>();

  protected readonly rows = computed(() =>
    this.buckets().map((bucket) => ({
      ...bucket,
      monthlyTarget: show(bucket.target === null ? undefined : inCents(bucket.target)),
      reviewTarget: show(reviewTarget(bucket, this.months())),
      shownActual: show(bucket.actual === null ? undefined : inCents(bucket.actual)),
      status: statusOf(bucket, this.months()),
    })),
  );
}
