import { Component, input, output } from '@angular/core';
import { AmountField } from '../amount-field/amount-field';
import { AmountEntry, Balance } from '../reviews';

/** The Assets or the Liabilities, with a field for the amount of each. */
@Component({
  imports: [AmountField],
  selector: 'app-balances-step',
  styleUrl: './balances-step.scss',
  templateUrl: './balances-step.html',
})
export class BalancesStep {
  readonly balances = input.required<Balance[]>();
  /** Not the whole list: until the next rendering the one here lacks what was just typed elsewhere. */
  readonly changed = output<{ index: number; entry: AmountEntry }>();
}
