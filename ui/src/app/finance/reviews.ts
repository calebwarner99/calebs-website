import { Amount, inCents, totalOf } from './amounts';
import { Entry, isUntouched, nameProblems, OpenReview, OpenStep, withUsedNames } from './entries';
import { countMonths, MonthRange } from './months';

/** An amount in a field. While what is typed there is not valid, that is kept beside the last valid amount. */
export interface AmountEntry {
  amount: Amount;
  invalid?: string;
}

interface Named {
  /** What was typed as the name or title since the one from before, whether it is valid or not. */
  typedName?: string;
}

/** An Asset or a Liability. */
export interface Balance extends AmountEntry, Named {
  name: string;
}

/** The Target is per month. The Actual is for all the Review's months. */
export interface Bucket extends Named {
  name: string;
  target: Amount;
  actual: Amount;
  /** What is typed as the Actual while it is not valid. */
  invalid?: string;
  /** The same for the Target. */
  invalidTarget?: string;
}

export interface ChecklistItem extends Named {
  name: string;
  ticked: boolean;
}

export type StepKind =
  'ASSETS' | 'LIABILITIES' | 'NET_WORTH' | 'BUCKETS' | 'CHECKLIST' | 'NOTES' | 'SUMMARY';

/** What does not apply to its kind is blank, false or empty. */
export interface Step extends Named {
  kind: StepKind;
  title: string;
  notes: string;
  viewed: boolean;
  exported: boolean;
  items: ChecklistItem[];
}

export interface ReviewDetails extends MonthRange {
  name: string;
}

export interface ReviewSummary extends ReviewDetails {
  id: number;
}

export interface Review extends ReviewDetails {
  steps: Step[];
  assets: Balance[];
  liabilities: Balance[];
  buckets: Bucket[];
}

export function emptyStep(kind: StepKind, title: string, items: string[] = []): Step {
  return {
    kind,
    title,
    notes: '',
    viewed: false,
    exported: false,
    items: items.map((name) => ({ name, ticked: false })),
  };
}

const balances = (names: string[]): Balance[] => names.map((name) => ({ name, amount: null }));

/** What the first Review starts from. */
export const STARTING: Omit<Review, keyof ReviewDetails> = {
  steps: [
    emptyStep('ASSETS', 'Assets'),
    emptyStep('LIABILITIES', 'Liabilities'),
    emptyStep('NET_WORTH', 'Net Worth'),
    emptyStep('BUCKETS', 'Buckets'),
    emptyStep('CHECKLIST', 'Checklist', [
      'Include bank statements',
      'Include credit card purchases',
    ]),
    emptyStep('NOTES', 'Notes'),
    emptyStep('SUMMARY', 'Summary'),
  ],
  assets: balances(['Checking', 'Savings', 'Investments']),
  liabilities: balances(['Credit cards', 'Loans']),
  buckets: ['Groceries', 'Gas', 'Restaurants', 'Merchandise'].map((name) => ({
    name,
    target: null,
    actual: null,
  })),
};

/** A Review set up like another, without what was filled in there. */
export function newReview(details: ReviewDetails, source = STARTING): Review {
  return {
    ...details,
    steps: source.steps.map(({ kind, title, items }) =>
      emptyStep(
        kind,
        title,
        items.map(({ name }) => name),
      ),
    ),
    assets: balances(source.assets.map(({ name }) => name)),
    liabilities: balances(source.liabilities.map(({ name }) => name)),
    buckets: source.buckets.map(({ name, target }) => ({ name, target, actual: null })),
  };
}

/** The Review as it is saved: without what is not valid, and without what the database can't hold. */
export function savedForm(review: Review): Review {
  const { name, startMonth, endMonth, steps, assets, liabilities, buckets } = withUsedNames(review);
  const withoutInvalid = (list: Balance[]) => list.map(({ name, amount }) => ({ name, amount }));
  return {
    name,
    startMonth,
    endMonth,
    steps: steps.map(({ kind, title, notes, viewed, exported, items }) => ({
      kind,
      title,
      notes: notes.replaceAll('\0', ''),
      viewed,
      exported,
      items: items.map(({ name, ticked }) => ({ name, ticked })),
    })),
    assets: withoutInvalid(assets),
    liabilities: withoutInvalid(liabilities),
    buckets: buckets.map(({ name, target, actual }) => ({ name, target, actual })),
  };
}

/** Whether the Step is filled in, or for some kinds done. A blank amount is not zero. */
export function isDone(review: Review, step: Step): boolean {
  switch (step.kind) {
    case 'ASSETS':
      return review.assets.some(({ amount }) => amount !== null);
    case 'LIABILITIES':
      return review.liabilities.some(({ amount }) => amount !== null);
    case 'NET_WORTH':
      return step.viewed;
    case 'BUCKETS':
      return review.buckets.some(({ actual }) => actual !== null);
    case 'CHECKLIST':
      return step.items.length > 0 && step.items.every(({ ticked }) => ticked);
    case 'NOTES':
      return step.notes.trim() !== '';
    case 'SUMMARY':
      return step.exported;
  }
}

/** The Assets, Liabilities, Buckets or Checklist items in a Step. Undefined for a kind that has none. */
export function entriesOf(review: OpenReview, step: OpenStep) {
  switch (step.kind) {
    case 'ASSETS':
      return review.assets;
    case 'LIABILITIES':
      return review.liabilities;
    case 'BUCKETS':
      return review.buckets;
    case 'CHECKLIST':
      return step.items;
    default:
      return undefined;
  }
}

/** What is typed but not valid, and where, as in "an amount in Assets". */
export function invalidEntries(review: OpenReview): string[] {
  const hasProblem = (list: Entry[]) =>
    nameProblems(list).some((problem, i) => problem && !isUntouched(list[i]));
  const found = hasProblem(review.steps) ? ['the title of a Step'] : [];
  for (const step of withUsedNames(review).steps) {
    // Not the Step's own items, which here lack those without a name.
    const original = review.steps.find(({ key }) => key === step.key)!;
    const entries: Entry[] = entriesOf(review, original) ?? [];
    const has = (field: string) =>
      entries.some((entry) => (entry as object as Record<string, unknown>)[field] !== undefined);
    if (hasProblem(entries)) found.push(`a name in ${step.title}`);
    if (has('invalidTarget')) found.push(`a Target in ${step.title}`);
    if (has('invalid')) found.push(`an amount in ${step.title}`);
  }
  return found;
}

export const hasStep = ({ steps }: Review, kind: StepKind) =>
  steps.some((step) => step.kind === kind);

/** In cents. */
export function netWorthOf({ assets, liabilities }: Review) {
  const totalAssets = totalOf(assets.map(({ amount }) => amount));
  const totalLiabilities = totalOf(liabilities.map(({ amount }) => amount));
  return { totalAssets, totalLiabilities, netWorth: totalAssets - totalLiabilities };
}

/** The Target for all the Review's months in cents, or undefined while blank. */
export function reviewTarget({ target }: Bucket, months: MonthRange): bigint | undefined {
  return target === null ? undefined : inCents(target) * BigInt(countMonths(months));
}

/** Blank while either amount is. */
export function statusOf(bucket: Bucket, months: MonthRange): 'Within Target' | 'Over Target' | '' {
  const target = reviewTarget(bucket, months);
  if (target === undefined || bucket.actual === null) return '';
  return inCents(bucket.actual) <= target ? 'Within Target' : 'Over Target';
}
