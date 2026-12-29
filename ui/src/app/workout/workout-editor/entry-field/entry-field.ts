import { Component, computed, input } from '@angular/core';
import { FieldTree, FormField } from '@angular/forms/signals';

/** A labelled text or number, with its error below once errors are to be shown. */
@Component({
  imports: [FormField],
  selector: 'app-entry-field',
  styleUrl: './entry-field.scss',
  templateUrl: './entry-field.html',
})
export class EntryField {
  readonly label = input.required<string>();
  readonly fieldId = input.required<string>();
  readonly field = input.required<FieldTree<string>>();
  readonly showErrors = input.required<boolean>();
  readonly inputMode = input<'text' | 'numeric'>('text');

  protected readonly error = computed(() =>
    this.showErrors() ? this.field()().errors()[0]?.message : undefined,
  );
}
