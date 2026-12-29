// Amounts are BigInts of whole cents: floating point can't hold every cent.

export function divideHalfUp(dividend: bigint, divisor: bigint): bigint {
  return (dividend * 2n + divisor) / (divisor * 2n);
}

/** As in "$1,234.50", or "$1,234" without a fraction. */
export function formatDollars(whole: bigint, fraction = ''): string {
  return `$${whole.toLocaleString('en-US')}${fraction && '.'}${fraction}`;
}
