import { Component, input } from '@angular/core';
import { FieldTree, FormField } from '@angular/forms/signals';

/** A labelled text box that is as tall as its text. */
@Component({
  imports: [FormField],
  selector: 'app-growing-text',
  styleUrl: './growing-text.scss',
  templateUrl: './growing-text.html',
})
export class GrowingText {
  readonly label = input.required<string>();
  readonly fieldId = input.required<string>();
  readonly field = input.required<FieldTree<string>>();
}
