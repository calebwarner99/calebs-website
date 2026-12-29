import { isVisibleName } from '../visible-name';
import type { Balance, Bucket, ChecklistItem, Review, Step } from './reviews';

/** Anything in a Review that has a name or, for a Step, a title. */
export type Entry = Step | Balance | Bucket | ChecklistItem;

/** Tells entries apart in the browser, as positions change and names can be the same. It is not saved. */
interface Keyed {
  key: number;
}

export interface OpenReview extends Review {
  steps: OpenStep[];
  assets: (Balance & Keyed)[];
  liabilities: (Balance & Keyed)[];
  buckets: (Bucket & Keyed)[];
}

export interface OpenStep extends Step, Keyed {
  items: (ChecklistItem & Keyed)[];
}

let lastKey = 0;
export const nextKey = () => ++lastKey;

/** Changes every list in the Review the same way: the Steps, the items of each, Assets and so on. */
function changeLists<R extends Review>(review: R, change: <T extends Entry>(list: T[]) => T[]): R {
  return {
    ...review,
    steps: change(review.steps.map((step) => ({ ...step, items: change(step.items) }))),
    assets: change(review.assets),
    liabilities: change(review.liabilities),
    buckets: change(review.buckets),
  };
}

const isKey = (entry: Entry, key: number) => (entry as Entry & Keyed).key === key;

export function withKeys(review: Review): OpenReview {
  return changeLists(review, (list) =>
    list.map((entry) => ({ ...entry, key: nextKey() })),
  ) as OpenReview;
}

/** Changes one entry or Step, wherever it is by now. */
export function changeEntry(
  review: OpenReview,
  key: number,
  change: Partial<Step & Balance & Bucket & ChecklistItem>,
): OpenReview {
  return changeLists(review, (list) =>
    list.map((entry) => (isKey(entry, key) ? { ...entry, ...change } : entry)),
  );
}

/** Moves an entry or Step within its list. At the end of the list it stays. */
export function moveEntry(review: OpenReview, key: number, by: -1 | 1): OpenReview {
  return changeLists(review, (list) => {
    const from = list.findIndex((entry) => isKey(entry, key));
    const to = from + by;
    if (from < 0 || to < 0 || to >= list.length) return list;
    const moved = [...list];
    moved.splice(to, 0, ...moved.splice(from, 1));
    return moved;
  });
}

export function removeEntry(review: OpenReview, key: number): OpenReview {
  return changeLists(review, (list) => list.filter((entry) => !isKey(entry, key)));
}

/** The backend refuses the null character. */
const clean = (typed: string) => typed.replaceAll('\0', '').trim();

export const nameOf = (entry: Entry) => ('title' in entry ? entry.title : entry.name);

/** For telling the visitor which one is meant: what is typed, else the name from before, else `unnamed`. */
export function displayName(entry: Entry, unnamed: string): string {
  const { typedName } = entry;
  const typed = typedName !== undefined && isVisibleName(typedName) ? clean(typedName) : '';
  return typed || nameOf(entry) || unnamed;
}

/** Whether it was only added, without entering anything, so that losing it is no loss. */
export function isUntouched(entry: Entry): boolean {
  const { amount, target, actual, invalid, invalidTarget, ticked } = entry as Partial<
    Balance & Bucket & ChecklistItem
  >;
  const values = [amount, target, actual, invalid, invalidTarget, ticked];
  return !displayName(entry, '') && values.every((value) => !value);
}

const withName = <T extends Entry>(entry: T, name: string): T => ({
  ...entry,
  ...('title' in entry ? { title: name } : { name }),
  typedName: undefined,
});

/**
 * The names to use, in the order of the list. For what is typed but not valid that is the name from before,
 * which is blank for a new entry. What is typed counts together, so that two Buckets can swap names.
 */
function usedNames(list: Entry[]): string[] {
  const kept = list.map((entry) => nameOf(entry));
  let used = list.map(({ typedName }, i) =>
    typedName !== undefined && isVisibleName(typedName) ? clean(typedName) : kept[i],
  );
  if (!list.some((entry) => 'target' in entry)) return used;
  // Going back to the name from before can take that name from another Bucket, so it can take a few rounds.
  for (;;) {
    const lower = used.map((name) => name.toLowerCase());
    const isTaken = (i: number) => lower.indexOf(lower[i]) !== lower.lastIndexOf(lower[i]);
    const next = used.map((name, i) => (isTaken(i) ? kept[i] : name));
    if (next.every((name, i) => name === used[i])) return used;
    used = next;
  }
}

/** For each entry of the list, why the name that is typed can't be used, if so. */
export function nameProblems(list: Entry[]): ('blank' | 'taken' | undefined)[] {
  const used = usedNames(list);
  return list.map(({ typedName }, i) => {
    if (typedName === undefined) return undefined;
    if (!isVisibleName(typedName)) return 'blank';
    return used[i] === clean(typedName) ? undefined : 'taken';
  });
}

/** The Review with only names that are valid. An entry that never had one is left out. */
export function withUsedNames<R extends Review>(review: R): R {
  return changeLists(review, (list) => {
    const used = usedNames(list);
    return list.map((entry, i) => withName(entry, used[i])).filter((entry) => nameOf(entry));
  });
}

/**
 * Makes the names that are typed and valid the ones to go back to. To be called when a name starts to be
 * edited, and not while it is, as it would then go back to a part of what is typed.
 */
export function keepNames(review: OpenReview): OpenReview {
  return changeLists(review, (list) => {
    const used = usedNames(list);
    const problems = nameProblems(list);
    return list.map((entry, i) =>
      entry.typedName === undefined || problems[i] ? entry : withName(entry, used[i]),
    );
  });
}
