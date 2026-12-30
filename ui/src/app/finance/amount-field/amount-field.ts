import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import {
  Amount,
  explainInvalid,
  formatExact,
  formatRounded,
  inCents,
  isUnfinished,
  parseAmount,
} from '../amounts';
import { AmountEntry } from '../reviews';

/**
 * An amount that may be blank, and negative unless `minZero`. It shows whole dollars, and cents while it is
 * being edited. An amount that is not valid leaves the one from before in place.
 */
@Component({
  selector: 'app-amount-field',
  templateUrl: './amount-field.html',
})
export class AmountField {
  readonly fieldId = input.required<string>();
  /** For a field without a label element. */
  readonly label = input<string>();
  readonly amount = input.required<Amount>();
  /** Whether it can't be negative, as for a Target. */
  readonly minZero = input(false);
  /** What was typed, if that is not valid. */
  readonly invalid = input<string>();
  readonly changed = output<AmountEntry>();

  /** Ahead of the inputs, which change only with the next rendering. */
  private readonly entry = linkedSignal<AmountEntry>(() => ({
    amount: this.amount(),
    invalid: this.invalid(),
  }));

  /** What is in the field while it is being edited. */
  private readonly typed = signal<string | undefined>(undefined);
  private before: Amount = null;

  protected readonly text = computed(() => {
    const { amount, invalid } = this.entry();
    const atRest = amount === null ? '' : formatRounded(inCents(amount));
    return this.typed() ?? invalid ?? atRest;
  });

  protected readonly error = computed(() => {
    const { amount, invalid } = this.entry();
    if (invalid === undefined) return undefined;
    const isNegative = parseAmount(invalid) !== undefined;
    if (!isNegative && this.typed() !== undefined && isUnfinished(invalid)) return undefined;
    const problem = isNegative ? 'Enter zero or more.' : explainInvalid(invalid);
    const kept = amount === null ? '' : ` Until then, ${formatExact(amount)} is kept.`;
    return `${problem}${kept}`;
  });

  protected startEditing(field: HTMLInputElement) {
    const { amount, invalid } = this.entry();
    this.before = amount;
    const text = invalid ?? amount ?? '';
    this.typed.set(text);
    // At once: what is typed before the next rendering would go into the rounded amount.
    field.value = text;
    field.select();
  }

  protected block(event: InputEvent) {
    // Anything else, such as pasting, shows an error instead.
    if (event.inputType === 'insertText' && /[^\d.,$-]/.test(event.data ?? '')) {
      event.preventDefault();
    }
  }

  protected edit(text: string) {
    this.typed.set(text);
    const parsed = parseAmount(text);
    const amount = this.minZero() && parsed?.startsWith('-') ? undefined : parsed;
    // Not the last valid one, which can be a part of what is typed now.
    this.entry.set(amount === undefined ? { amount: this.before, invalid: text } : { amount });
    this.changed.emit(this.entry());
  }

  protected stopEditing(field: HTMLInputElement) {
    this.typed.set(undefined);
    // When left before the next rendering, that finds the same text as in the one before, and changes nothing.
    field.value = this.text();
  }
}
