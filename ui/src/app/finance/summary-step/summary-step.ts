import { Component, computed, input, output } from '@angular/core';
import { BucketsTable } from '../buckets-table/buckets-table';
import { OpenReview } from '../entries';
import { NetWorth } from '../net-worth/net-worth';
import { StepKind } from '../reviews';

/** The Assets and Liabilities are part of Net Worth. */
const SHOWN: StepKind[] = ['NET_WORTH', 'BUCKETS', 'CHECKLIST', 'NOTES'];

/** The other Steps of the Review on one screen in their order, to look at and to export. */
@Component({
  imports: [BucketsTable, NetWorth],
  selector: 'app-summary-step',
  styleUrl: './summary-step.scss',
  templateUrl: './summary-step.html',
})
export class SummaryStep {
  readonly review = input.required<OpenReview>();
  readonly exporting = input(false);
  readonly disabled = input(false);
  /** When the visitor asks for the Excel file. */
  readonly exported = output();

  protected readonly steps = computed(() =>
    this.review().steps.filter(({ kind }) => SHOWN.includes(kind)),
  );
}
