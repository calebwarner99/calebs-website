import { Component, input } from '@angular/core';
import { FieldTree, FormField } from '@angular/forms/signals';

/** A labelled number, with an error below while it is invalid. */
@Component({
  imports: [FormField],
  selector: 'app-amount-field',
  templateUrl: './amount-field.html',
})
export class AmountField {
  readonly label = input.required<string>();
  readonly fieldId = input.required<string>();
  readonly field = input.required<FieldTree<string>>();
}
