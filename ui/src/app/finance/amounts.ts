import { divideHalfUp, formatDollars } from '../money';

/** Exact dollars with two decimals, as in "-1234.50", or null while blank. The backend uses the same text. */
export type Amount = string | null;

/** As many as the database holds. */
const MAX_WHOLE_DIGITS = 13;

/** What someone typed, which may have a dollar sign and commas. Undefined if it is no amount at all. */
function read(text: string): { amount: Amount; tooLarge: boolean } | undefined {
  const typed = text.trim();
  if (!typed) return { amount: null, tooLarge: false };
  const match = /^(-?)\$?(\d+|\d{1,3}(?:,\d{3})+)?(?:\.(\d{0,2}))?$/.exec(typed);
  if (!match) return undefined;
  const [, sign, whole = '', fraction = ''] = match;
  if (!whole && !fraction) return undefined;
  const dollars = String(BigInt(whole.replaceAll(',', '')));
  const amount = `${dollars}.${fraction.padEnd(2, '0')}`;
  return {
    amount: sign && inCents(amount) ? `-${amount}` : amount,
    tooLarge: dollars.length > MAX_WHOLE_DIGITS,
  };
}

/** The amount in what someone typed, or undefined if it can't be used. */
export function parseAmount(text: string): Amount | undefined {
  const typed = read(text);
  return typed?.tooLarge ? undefined : typed?.amount;
}

/** Whether it would be an amount if it were smaller. */
export const isOverLimit = (text: string) => !!read(text)?.tooLarge;

/** What to say about an amount that can't be used. */
export function explainInvalid(text: string): string {
  return isOverLimit(text)
    ? `That is too large. Use at most ${MAX_WHOLE_DIGITS} digits before the cents.`
    : 'Enter an amount such as 1234.56 or -20.';
}

/** Whether typing on could still make it valid, as after the "-" of "-5" or the "1," of "1,000". */
export function isUnfinished(text: string): boolean {
  return ['0', '00', '000'].some((rest) => parseAmount(text + rest) !== undefined);
}

/** A blank amount counts as zero. */
export function inCents(amount: Amount): bigint {
  return BigInt((amount ?? '0').replace('.', ''));
}

/** The other way around. */
export function toAmount(cents: bigint): string {
  const digits = String(cents < 0n ? -cents : cents).padStart(3, '0');
  return `${cents < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** Whether the database can't hold it. */
export function isTooLarge(cents: bigint): boolean {
  return parseAmount(toAmount(cents)) === undefined;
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
