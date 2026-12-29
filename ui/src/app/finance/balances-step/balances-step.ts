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
  readonly changed = output<Balance[]>();

  protected edit(index: number, entry: AmountEntry) {
    this.changed.emit(
      this.balances().map(({ name, ...kept }, i) => ({ name, ...(i === index ? entry : kept) })),
    );
  }
}
