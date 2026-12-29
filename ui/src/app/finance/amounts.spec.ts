import {
  explainInvalid,
  formatExact,
  formatRounded,
  inCents,
  isUnfinished,
  parseAmount,
  totalOf,
} from './amounts';

describe('amounts', () => {
  it.each([
    ['', null],
    ['  ', null],
    ['0', '0.00'],
    ['-0', '0.00'],
    ['5', '5.00'],
    ['5.', '5.00'],
    ['.5', '0.50'],
    ['-.05', '-0.05'],
    ['007', '7.00'],
    [' 1234.5 ', '1234.50'],
    ['$1,234.56', '1234.56'],
    ['-$1,234,567', '-1234567.00'],
    ['9999999999999.99', '9999999999999.99'],
  ])('should read %j as %j', (text, amount) => {
    expect(parseAmount(text)).toBe(amount);
  });

  it.each([
    'abc',
    '1.005',
    '1,23',
    '12,34,567',
    '1234,567',
    '1.2.3',
    '1-2',
    '--1',
    '$',
    '-',
    '.',
    '1e3',
    '10000000000000',
  ])('should not read %j', (text) => {
    expect(parseAmount(text)).toBeUndefined();
  });

  it('should say when an amount is too large', () => {
    for (const text of ['10000000000000', '-$10,000,000,000,000.00']) {
      expect(explainInvalid(text)).toContain('too large');
    }
    expect(explainInvalid('1.005')).toBe('Enter an amount such as 1234.56 or -20.');
  });

  it('should tell an amount that is still being typed from a wrong one', () => {
    expect(
      ['-', '$', '-$', '.', '1,', '1,2', '1,23'].filter((text) => !isUnfinished(text)),
    ).toEqual([]);
    expect(['1.005', 'x', '1,2345', '10000000000000'].filter(isUnfinished)).toEqual([]);
  });

  it('should add up without losing a cent', () => {
    expect(totalOf(['0.10', '0.20', null, '-0.30'])).toBe(0n);
    expect(totalOf(['9999999999999.99', '0.01'])).toBe(1_000_000_000_000_000n);
    expect(inCents('-0.05')).toBe(-5n);
  });

  it.each([
    [0n, '$0'],
    [49n, '$0'],
    [50n, '$1'],
    [-49n, '$0'],
    [-50n, '-$1'],
    [123_450n, '$1,235'],
    [-123_449n, '-$1,234'],
  ])('should show %s cents to the nearest dollar', (cents, text) => {
    expect(formatRounded(cents)).toBe(text);
  });

  it('should show an exact amount with its cents', () => {
    expect(formatExact('1234.50')).toBe('$1,234.50');
    expect(formatExact('-0.05')).toBe('-$0.05');
  });
});
