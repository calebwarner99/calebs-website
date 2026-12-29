import { Component, input } from '@angular/core';
import { BucketsTable } from '../buckets-table/buckets-table';
import { NetWorth } from '../net-worth/net-worth';
import { Review } from '../reviews';

/** Everything in the Review on one screen, to look at. */
@Component({
  imports: [BucketsTable, NetWorth],
  selector: 'app-summary-step',
  styleUrl: './summary-step.scss',
  templateUrl: './summary-step.html',
})
export class SummaryStep {
  readonly review = input.required<Review>();
}
