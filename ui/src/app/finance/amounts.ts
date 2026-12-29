import { divideHalfUp, formatDollars } from '../money';

/** Exact dollars with two decimals, as in "-1234.50", or null while blank. The backend uses the same text. */
export type Amount = string | null;

/** As many as the database holds. */
const MAX_WHOLE_DIGITS = 13;

/** The amount in what someone typed, which may have a dollar sign and commas. Undefined if it is not valid. */
export function parseAmount(text: string): Amount | undefined {
  const typed = text.trim();
  if (!typed) return null;
  const match = /^(-?)\$?(\d+|\d{1,3}(?:,\d{3})+)?(?:\.(\d{0,2}))?$/.exec(typed);
  if (!match) return undefined;
  const [, sign, whole = '', fraction = ''] = match;
  if (!whole && !fraction) return undefined;
  const dollars = String(BigInt(whole.replaceAll(',', '')));
  if (dollars.length > MAX_WHOLE_DIGITS) return undefined;
  const amount = `${dollars}.${fraction.padEnd(2, '0')}`;
  return sign && inCents(amount) ? `-${amount}` : amount;
}

/** Whether typing on could still make it valid, as after the "-" of "-5" or the "1," of "1,000". */
export function isUnfinished(text: string): boolean {
  return ['0', '00', '000'].some((rest) => parseAmount(text + rest) !== undefined);
}

/** A blank amount counts as zero. */
export function inCents(amount: Amount): bigint {
  return BigInt((amount ?? '0').replace('.', ''));
}

export function totalOf(amounts: Amount[]): bigint {
  return amounts.reduce((sum, amount) => sum + inCents(amount), 0n);
}

/** To the nearest dollar, as in "-$1,235". Half a dollar rounds away from zero. */
export function formatRounded(cents: bigint): string {
  const dollars = divideHalfUp(cents < 0n ? -cents : cents, 100n);
  return `${cents < 0n && dollars ? '-' : ''}${formatDollars(dollars)}`;
}

/** As in "-$1,234.50". */
export function formatExact(amount: string): string {
  const [whole, fraction] = amount.replace('-', '').split('.');
  return `${amount.startsWith('-') ? '-' : ''}${formatDollars(BigInt(whole), fraction)}`;
}
