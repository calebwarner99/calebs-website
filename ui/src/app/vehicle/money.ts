import { Part, Taxes } from './report-entries';

// Numbers stay decimal text and whole cents throughout: floating point would round 1.005 down.

/** Whether the text is a number of zero or more, or blank, which counts as zero. */
export function isAmount(text: string): boolean {
  return /^(\d+(\.\d*)?|\.\d+)?$/.test(text.trim());
}

function parse(amount: string) {
  const [whole, fraction = ''] = amount.trim().split('.');
  return { whole: BigInt(whole), fraction, digits: BigInt(whole + fraction) };
}

function divideHalfUp(dividend: bigint, divisor: bigint): bigint {
  return (dividend * 2n + divisor) / (divisor * 2n);
}

/** Quantity times unit cost in cents, or undefined while either is invalid. */
export function lineTotal({ quantity, unitCost }: Part): bigint | undefined {
  if (!isAmount(quantity) || !isAmount(unitCost)) return undefined;
  const count = parse(quantity);
  const cost = parse(unitCost);
  const scale = 10n ** BigInt(count.fraction.length + cost.fraction.length);
  return divideHalfUp(count.digits * cost.digits * 100n, scale);
}

export interface Total {
  label: string;
  /** Undefined while a number it depends on is invalid. */
  cents: bigint | undefined;
}

/** The lines below the Parts, which are the same in the form and the Report. */
export function partsTotals(parts: Part[], { added, rate }: Taxes): Total[] {
  const subtotal = parts.reduce<bigint | undefined>((sum, part) => add(sum, lineTotal(part)), 0n);
  if (!added) return [{ label: 'Total parts cost', cents: subtotal }];

  const validRate = isAmount(rate);
  const tax = validRate && subtotal !== undefined ? taxOn(subtotal, rate) : undefined;
  return [
    { label: 'Subtotal', cents: subtotal },
    { label: validRate ? `Tax (${formatRate(rate)})` : 'Tax', cents: tax },
    { label: 'Total', cents: add(subtotal, tax) },
  ];
}

function add(a: bigint | undefined, b: bigint | undefined): bigint | undefined {
  return a === undefined || b === undefined ? undefined : a + b;
}

function taxOn(cents: bigint, rate: string): bigint {
  const { fraction, digits } = parse(rate);
  return divideHalfUp(cents * digits, 100n * 10n ** BigInt(fraction.length));
}

/** A blank rate shows as the zero it counts as. */
function formatRate(rate: string): string {
  const { whole, fraction } = parse(rate);
  return `${whole}${fraction && '.'}${fraction}%`;
}

export function formatCents(cents: bigint | undefined): string {
  if (cents === undefined) return '—';
  return formatDollars(cents / 100n, String(cents % 100n).padStart(2, '0'));
}

/** Keeps fractions of a cent, so that the line total still adds up. */
export function formatUnitCost(unitCost: string): string {
  if (!unitCost.trim()) return '';
  const { whole, fraction } = parse(unitCost);
  return formatDollars(whole, fraction.padEnd(2, '0'));
}

function formatDollars(whole: bigint, fraction: string): string {
  return `$${whole.toLocaleString('en-US')}.${fraction}`;
}
