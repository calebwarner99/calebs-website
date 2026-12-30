import { Component, input } from '@angular/core';
import { Amount, formatRounded, inCents } from '../amounts';
import { BucketsTable } from '../buckets-table/buckets-table';
import { OpenReview, OpenStep } from '../entries';
import { NetWorth } from '../net-worth/net-worth';

/** Steps of a Review below each other, to look at. */
@Component({
  imports: [BucketsTable, NetWorth],
  selector: 'app-review-overview',
  styleUrl: './review-overview.scss',
  templateUrl: './review-overview.html',
})
export class ReviewOverview {
  readonly review = input.required<OpenReview>();
  /** Those to show. */
  readonly steps = input.required<OpenStep[]>();

  /** The Assets or Liabilities, if the Step has those. */
  protected balancesOf({ kind }: OpenStep) {
    if (kind === 'ASSETS') return this.review().assets;
    return kind === 'LIABILITIES' ? this.review().liabilities : undefined;
  }

  protected show(amount: Amount) {
    return amount === null ? '—' : formatRounded(inCents(amount));
  }
}
