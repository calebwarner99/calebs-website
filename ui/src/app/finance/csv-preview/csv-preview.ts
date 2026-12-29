import {
  ChangeDetectorRef,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { formatRounded, isTooLarge, toAmount } from '../amounts';
import { CsvContents } from '../csv-import/csv-import';
import { nextKey, OpenReview, withUsedNames } from '../entries';
import { CsvMapping } from '../review-storage';

/** How many skipped rows show at first, and more at a time. All of thousands would freeze the page. */
const SKIPPED_AT_A_TIME = 200;

/** What to do with a name that no Bucket has: the key of a Bucket to add it to, or one of these. */
type Choice = number | 'new' | 'ignore';

export interface AcceptedCsv {
  /** To whatever the Review is by then. */
  change: (review: OpenReview) => OpenReview;
  /** The choices that are not remembered yet. */
  mappings: CsvMapping[];
}

interface NewBucket {
  name: string;
  cents: bigint;
}

/** Sets every Actual, to zero for a Bucket without a total, and adds the new Buckets. */
function replaceActuals(
  review: OpenReview,
  totals: ReadonlyMap<number, bigint>,
  added: readonly NewBucket[],
): OpenReview {
  // Not one that was added without a name, as nothing shows it.
  const shown = new Set(withUsedNames(review).buckets.map(({ key }) => key));
  return {
    ...review,
    buckets: [
      ...review.buckets.map((bucket) =>
        shown.has(bucket.key)
          ? { ...bucket, actual: toAmount(totals.get(bucket.key) ?? 0n), invalid: undefined }
          : bucket,
      ),
      ...added.map(({ name, cents }) => ({
        key: nextKey(),
        name,
        target: null,
        actual: toAmount(cents),
      })),
    ],
  };
}

/** Shows the totals of a CSV before they replace the Actuals, and asks about the names that no Bucket has. */
@Component({
  selector: 'app-csv-preview',
  styleUrl: './csv-preview.scss',
  templateUrl: './csv-preview.html',
})
export class CsvPreview {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private readonly changeDetector = inject(ChangeDetectorRef);

  readonly contents = input.required<CsvContents>();
  readonly buckets = input.required<OpenReview['buckets']>();
  readonly accepted = output<AcceptedCsv>();
  readonly cancelled = output<void>();

  protected readonly spending = computed(() => this.contents().spending);

  private readonly skippedShown = signal(SKIPPED_AT_A_TIME);
  protected readonly skipped = computed(() =>
    this.spending().skipped.slice(0, this.skippedShown()),
  );

  /** By name in lower case. */
  private readonly bucketKeys = computed(
    () => new Map(this.buckets().map(({ key, name }) => [name.trim().toLowerCase(), key])),
  );

  /** What was chosen before, except a Bucket that this Review does not have. */
  private readonly earlier = computed(() => {
    const choices = new Map<string, Choice>();
    for (const { csvName, bucket } of this.contents().earlier.mappings) {
      const choice =
        bucket === null ? 'ignore' : this.bucketKeys().get(bucket.trim().toLowerCase());
      if (choice !== undefined) choices.set(csvName, choice);
    }
    return choices;
  });

  /** What is chosen here, by name in lower case. */
  private readonly chosen = signal<ReadonlyMap<string, Choice>>(new Map());

  protected readonly unknown = computed(() =>
    this.spending()
      .names.filter(({ key }) => !this.bucketKeys().has(key))
      .map((name) => ({
        ...name,
        total: formatRounded(name.cents),
        choice: this.chosen().get(name.key) ?? this.earlier().get(name.key),
      })),
  );
  protected readonly undecided = computed(
    () => this.unknown().filter(({ choice }) => choice === undefined).length,
  );

  private readonly added = computed(() => this.unknown().filter(({ choice }) => choice === 'new'));

  /** In cents, by the key of the Bucket. */
  private readonly totals = computed(() => {
    const choices = new Map(this.unknown().map(({ key, choice }) => [key, choice]));
    const totals = new Map<number, bigint>();
    for (const { key, cents } of this.spending().names) {
      const bucket = this.bucketKeys().get(key) ?? choices.get(key);
      if (typeof bucket === 'number') totals.set(bucket, (totals.get(bucket) ?? 0n) + cents);
    }
    return totals;
  });

  protected readonly rows = computed(() =>
    [
      ...this.buckets().map(({ key, name }) => ({
        name,
        cents: this.totals().get(key) ?? 0n,
        isNew: false,
      })),
      ...this.added().map(({ name, cents }) => ({ name, cents, isNew: true })),
    ].map((row) => ({ ...row, total: formatRounded(row.cents), tooLarge: isTooLarge(row.cents) })),
  );

  /** Why it can't be accepted yet. */
  protected readonly obstacle = computed(() => {
    const count = this.undecided();
    if (count) return `Choose what to do with ${count} ${count === 1 ? 'name' : 'names'} first.`;
    const tooLarge = this.rows().find((row) => row.tooLarge);
    return tooLarge ? `The total for “${tooLarge.name}” is too large to be saved.` : '';
  });

  protected choose(name: string, value: string) {
    const choice = value === 'new' || value === 'ignore' ? value : Number(value);
    this.chosen.update((chosen) => new Map(chosen).set(name, choice));
  }

  /** Moves the focus to the first row that is new, as the button goes away in the end. */
  protected showMore() {
    const shown = this.skippedShown();
    this.skippedShown.set(shown + SKIPPED_AT_A_TIME);
    this.changeDetector.detectChanges();
    this.element.querySelectorAll('li')[shown].focus();
  }

  protected accept() {
    if (this.obstacle()) {
      [...this.element.querySelectorAll('select')].find(({ value }) => !value)?.focus();
      return;
    }
    const [totals, added] = [this.totals(), this.added()];
    this.accepted.emit({
      change: (review) => replaceActuals(review, totals, added),
      mappings: this.newMappings(),
    });
  }

  private newMappings(): CsvMapping[] {
    const before = new Map(
      this.contents().earlier.mappings.map(({ csvName, bucket }) => [csvName, bucket]),
    );
    const nameOf = new Map(this.buckets().map(({ key, name }) => [key, name]));
    return this.unknown()
      .map(({ key, name, choice }) => {
        if (choice === 'ignore') return { csvName: key, bucket: null };
        return { csvName: key, bucket: typeof choice === 'number' ? nameOf.get(choice)! : name };
      })
      .filter(({ csvName, bucket }) => before.get(csvName) !== bucket);
  }
}
