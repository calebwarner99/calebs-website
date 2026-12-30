import { Component, input } from '@angular/core';
import { FieldTree, FormField } from '@angular/forms/signals';

/** A labelled date with a button that opens the browser's own picker. */
@Component({
  imports: [FormField],
  selector: 'app-date-field',
  styleUrl: './date-field.scss',
  templateUrl: './date-field.html',
})
export class DateField {
  readonly label = input.required<string>();
  readonly fieldId = input.required<string>();
  readonly field = input.required<FieldTree<string>>();
}
