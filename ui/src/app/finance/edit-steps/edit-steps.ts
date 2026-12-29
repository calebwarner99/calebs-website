import { Component, computed, input, output } from '@angular/core';
import { AmountField } from '../amount-field/amount-field';
import {
  changeEntry,
  displayName,
  moveEntry,
  nameOf,
  nameProblems,
  nextKey,
  OpenReview,
  OpenStep,
  removeEntry,
} from '../entries';
import { AmountEntry, entriesOf, StepKind } from '../reviews';
import { EditRow } from './edit-row/edit-row';
import {
  addableKinds,
  addEntry,
  addStep,
  ENTRY_NAMES,
  KIND_NAMES,
  lossOfEntry,
  lossOfStep,
  OpenEntry,
  removeStep,
  unnamedEntry,
} from './step-edits';

/** A change to whatever the Review is by then, and what gets the focus after it. */
export interface StepsEdit {
  change: (review: OpenReview) => OpenReview;
  focus?: string;
}

/** What a row shows of a Step or entry. */
function rowsOf<T extends OpenStep | OpenEntry>(list: T[], unnamed = '') {
  const problems = nameProblems(list);
  return list.map((entry, i) => ({
    entry,
    key: entry.key,
    name: displayName(entry, unnamed),
    kept: nameOf(entry),
    text: entry.typedName ?? nameOf(entry),
    problem: problems[i],
  }));
}

/** Changes the Steps of a Review and what is in them. */
@Component({
  imports: [AmountField, EditRow],
  selector: 'app-edit-steps',
  styleUrl: './edit-steps.scss',
  templateUrl: './edit-steps.html',
})
export class EditSteps {
  readonly review = input.required<OpenReview>();
  readonly edited = output<StepsEdit>();
  /** A name starts to be edited. */
  readonly started = output<void>();

  protected readonly steps = computed(() =>
    rowsOf(this.review().steps).map((row) => {
      const { kind } = row.entry;
      const entries: OpenEntry[] = entriesOf(this.review(), row.entry) ?? [];
      return {
        ...row,
        label: `${KIND_NAMES[kind]} title`,
        entryName: ENTRY_NAMES[kind],
        entries: rowsOf(entries, unnamedEntry(kind)).map((entryRow) => ({
          ...entryRow,
          bucket: 'target' in entryRow.entry ? entryRow.entry : undefined,
        })),
      };
    }),
  );

  protected readonly addable = computed(() =>
    addableKinds(this.review()).map((kind) => ({ kind, name: KIND_NAMES[kind] })),
  );

  protected rename(key: number, typedName: string) {
    this.edited.emit({ change: (review) => changeEntry(review, key, { typedName }) });
  }

  protected setTarget(key: number, { amount, invalid }: AmountEntry) {
    const target = { target: amount, invalidTarget: invalid };
    this.edited.emit({ change: (review) => changeEntry(review, key, target) });
  }

  /** The focus moves along, so that pressing again moves it on. */
  protected move(key: number, by: -1 | 1) {
    this.edited.emit({
      change: (review) => moveEntry(review, key, by),
      focus: `#edit-${key} ${by < 0 ? '.move-up' : '.move-down'}`,
    });
  }

  protected addStep(kind: StepKind) {
    const key = nextKey();
    this.edited.emit({
      change: (review) => addStep(review, kind, key),
      focus: `#edit-name-${key}`,
    });
  }

  protected addEntry(step: OpenStep) {
    const key = nextKey();
    this.edited.emit({
      change: (review) => addEntry(review, step, key),
      focus: `#edit-name-${key}`,
    });
  }

  protected removeStep(step: OpenStep, name: string) {
    if (!this.confirmLoss(name, lossOfStep(this.review(), step))) return;
    this.edited.emit({
      change: (review) => removeStep(review, step),
      focus: this.removeButtonAfter(this.review().steps, step.key) ?? '#add-CHECKLIST',
    });
  }

  protected removeEntry(step: OpenStep, entry: OpenEntry, name: string) {
    if (!this.confirmLoss(name, lossOfEntry(entry))) return;
    const entries: OpenEntry[] = entriesOf(this.review(), step)!;
    this.edited.emit({
      change: (review) => removeEntry(review, entry.key),
      focus: this.removeButtonAfter(entries, entry.key) ?? `#edit-${step.key} .add`,
    });
  }

  private confirmLoss(name: string, loss: string) {
    return !loss || confirm(`Remove “${name}”? This also deletes ${loss}, from this Review only.`);
  }

  private removeButtonAfter(list: { key: number }[], key: number) {
    const next = list[list.findIndex((entry) => entry.key === key) + 1];
    return next && `#edit-${next.key} .remove`;
  }
}
