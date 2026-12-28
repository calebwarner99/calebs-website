import { Part } from './report-entries';

// Numbers stay decimal text and whole cents throughout: floating point would round 1.005 down.

/** Whether the text is a number of zero or more, or blank, which counts as zero. */
export function isAmount(text: string): boolean {
  return /^(\d+(\.\d*)?|\.\d+)?$/.test(text.trim());
}

function parse(amount: string) {
  const [whole, fraction = ''] = amount.trim().split('.');
  return { whole: BigInt(whole), fraction, digits: BigInt(whole + fraction) };
}

/** Quantity times unit cost in cents, with half a cent rounded up. */
export function lineTotal({ quantity, unitCost }: Part): bigint {
  const count = parse(quantity);
  const cost = parse(unitCost);
  const scale = 10n ** BigInt(count.fraction.length + cost.fraction.length);
  return (count.digits * cost.digits * 200n + scale) / (scale * 2n);
}

export function partsTotal(parts: Part[]): bigint {
  return parts.reduce((total, part) => total + lineTotal(part), 0n);
}

export function formatCents(cents: bigint): string {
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
