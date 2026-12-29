import { Component, computed, input, output, signal } from '@angular/core';

/** A name that can be changed, with buttons to move and remove what has it. */
@Component({
  selector: 'app-edit-row',
  styleUrl: './edit-row.scss',
  templateUrl: './edit-row.html',
})
export class EditRow {
  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  /** The name as it is typed. */
  readonly text = input.required<string>();
  /** The last valid name, or blank if there never was one. */
  readonly kept = input.required<string>();
  readonly problem = input<'blank' | 'taken'>();
  readonly first = input.required<boolean>();
  readonly last = input.required<boolean>();

  readonly started = output<void>();
  readonly renamed = output<string>();
  readonly moved = output<-1 | 1>();
  readonly removed = output<void>();

  protected readonly focused = signal(false);

  protected readonly message = computed(() => {
    const problem = this.problem();
    if (!problem) return undefined;
    const kept = this.kept() ? ` Until then, “${this.kept()}” is kept.` : '';
    const message = problem === 'blank' ? 'Enter a name.' : 'Another Bucket has this name.';
    return `${message}${kept}`;
  });

  /** For a new entry the message is only a hint until its field is left. */
  protected readonly isError = computed(
    () => !!this.message() && (!!this.kept() || !!this.text() || !this.focused()),
  );

  protected start() {
    this.focused.set(true);
    this.started.emit();
  }
}
