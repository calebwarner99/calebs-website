import { Component, computed, input } from '@angular/core';
import { formatRounded } from '../amounts';
import { hasStep, netWorthOf, Review } from '../reviews';

/** Net worth, and the totals that it comes from. The total of a Step that is missing is left out. */
@Component({
  selector: 'app-net-worth',
  styleUrl: './net-worth.scss',
  templateUrl: './net-worth.html',
})
export class NetWorth {
  readonly review = input.required<Review>();

  protected readonly figures = computed(() => {
    const review = this.review();
    const { totalAssets, totalLiabilities, netWorth } = netWorthOf(review);
    const totals = [
      { kind: 'ASSETS' as const, label: 'Total Assets', cents: totalAssets },
      { kind: 'LIABILITIES' as const, label: 'Total Liabilities', cents: totalLiabilities },
    ].filter(({ kind }) => hasStep(review, kind));
    if (!totals.length) return [];
    return [...totals, { label: 'Net worth', cents: netWorth }].map(({ label, cents }) => ({
      label,
      amount: formatRounded(cents),
      main: label === 'Net worth',
    }));
  });
}
