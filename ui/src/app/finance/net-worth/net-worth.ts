import { Component, computed, input } from '@angular/core';
import { formatRounded } from '../amounts';
import { netWorthOf, Review } from '../reviews';

/** Net worth, and the totals that it comes from. */
@Component({
  selector: 'app-net-worth',
  styleUrl: './net-worth.scss',
  templateUrl: './net-worth.html',
})
export class NetWorth {
  readonly review = input.required<Review>();

  protected readonly figures = computed(() => {
    const { totalAssets, totalLiabilities, netWorth } = netWorthOf(this.review());
    return [
      { label: 'Total Assets', amount: formatRounded(totalAssets), main: false },
      { label: 'Total Liabilities', amount: formatRounded(totalLiabilities), main: false },
      { label: 'Net worth', amount: formatRounded(netWorth), main: true },
    ];
  });
}
