import { Amount, formatExact } from '../amounts';
import { displayName, isUntouched, nextKey, OpenReview, OpenStep, removeEntry } from '../entries';
import { emptyStep, entriesOf, hasStep, STARTING, StepKind } from '../reviews';

const REPEATABLE: StepKind[] = ['CHECKLIST', 'NOTES'];

/** What each kind is called, which is the title that it starts with. */
export const KIND_NAMES = Object.fromEntries(
  STARTING.steps.map(({ kind, title }) => [kind, title]),
) as Record<StepKind, string>;

/** What one entry in a Step of the kind is called. The other kinds have none. */
export const ENTRY_NAMES: Partial<Record<StepKind, string>> = {
  ASSETS: 'Asset',
  LIABILITIES: 'Liability',
  BUCKETS: 'Bucket',
  CHECKLIST: 'Item',
};

export const unnamedEntry = (kind: StepKind) => `New ${ENTRY_NAMES[kind]}`;

/** Checklist and Notes, and the kinds that the Review does not have. */
export function addableKinds(review: OpenReview): StepKind[] {
  const missing = STARTING.steps.map(({ kind }) => kind).filter((kind) => !hasStep(review, kind));
  return [...REPEATABLE, ...missing.filter((kind) => !REPEATABLE.includes(kind))];
}

/**
 * Adds an empty Step. A Checklist or Notes comes last, but before a Summary at the end. Any other kind comes
 * after the kinds that a first Review has before it.
 */
export function addStep(review: OpenReview, kind: StepKind, key: number): OpenReview {
  const order = STARTING.steps.map((step) => step.kind);
  const rank = REPEATABLE.includes(kind) ? order.indexOf('SUMMARY') : order.indexOf(kind);
  const position = review.steps.reduce(
    (after, step, i) => (order.indexOf(step.kind) < rank ? i + 1 : after),
    0,
  );
  const titles = review.steps.map((step) => step.title);
  let title = KIND_NAMES[kind];
  for (let number = 2; titles.includes(title); number++) title = `${KIND_NAMES[kind]} ${number}`;
  const steps = [...review.steps];
  steps.splice(position, 0, { ...emptyStep(kind, title), items: [], key });
  return { ...review, steps };
}

/** Adds an entry without a name to the end of a Step. */
export function addEntry(review: OpenReview, step: OpenStep, key: number): OpenReview {
  const entry = { key, name: '', typedName: '' };
  switch (step.kind) {
    case 'ASSETS':
      return { ...review, assets: [...review.assets, { ...entry, amount: null }] };
    case 'LIABILITIES':
      return { ...review, liabilities: [...review.liabilities, { ...entry, amount: null }] };
    case 'BUCKETS':
      return { ...review, buckets: [...review.buckets, { ...entry, target: null, actual: null }] };
    default:
      return {
        ...review,
        steps: review.steps.map((other) =>
          other.key === step.key
            ? { ...other, items: [...other.items, { ...entry, ticked: false }] }
            : other,
        ),
      };
  }
}

/** Removes a Step together with what is in it. */
export function removeStep(review: OpenReview, { key, kind }: OpenStep): OpenReview {
  return {
    ...removeEntry(review, key),
    ...(kind === 'ASSETS' && { assets: [] }),
    ...(kind === 'LIABILITIES' && { liabilities: [] }),
    ...(kind === 'BUCKETS' && { buckets: [] }),
  };
}

export type OpenEntry = NonNullable<ReturnType<typeof entriesOf>>[number];

function describe(what: string, amount: Amount, invalid?: string): string[] {
  if (invalid !== undefined) return [`its ${what} (“${invalid}”)`];
  return amount === null ? [] : [`its ${what} of ${formatExact(amount)}`];
}

/** What is lost by removing an entry, besides its name. Blank if nothing. */
export function lossOfEntry(entry: OpenEntry): string {
  if ('ticked' in entry) return entry.ticked ? 'its tick' : '';
  if ('amount' in entry) return describe('amount', entry.amount, entry.invalid).join('');
  return [
    ...describe('monthly Target', entry.target, entry.invalidTarget),
    ...describe('Actual', entry.actual, entry.invalid),
  ].join(' and ');
}

/** What is lost by removing a Step: its Notes, or its entries even without amounts. Blank if nothing. */
export function lossOfStep(review: OpenReview, step: OpenStep): string {
  if (step.kind === 'NOTES') return step.notes.trim() && 'the text in it';
  const entries = (entriesOf(review, step) ?? []).filter((entry) => !isUntouched(entry));
  if (!entries.length) return '';
  const names = entries
    .map((entry) => `“${displayName(entry, unnamedEntry(step.kind))}”`)
    .join(', ');
  const filled = entries.some((entry) => lossOfEntry(entry));
  const what = { ASSETS: 'amounts', LIABILITIES: 'amounts', BUCKETS: 'Targets and Actuals' };
  const details = what[step.kind as keyof typeof what] ?? 'ticks';
  return filled ? `${names}, with their ${details}` : names;
}
