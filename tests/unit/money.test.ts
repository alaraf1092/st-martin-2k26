import { describe, expect, it } from 'vitest';
import { basisPoints, formatTaka, paisaToDecimalString, parsePercentToBp, parseTaka, sumPaisa, toPaisa } from '../../src/lib/money';

describe('money', () => {
  it('parses taka input with string arithmetic only', () => {
    expect(parseTaka('2400')).toBe(240000);
    expect(parseTaka('2,400.5')).toBe(240050);
    expect(parseTaka('৳ 1,234.56')).toBe(123456);
    expect(parseTaka('০.১০')).toBe(10); // Bangla digits
    expect(parseTaka('0.1')).toBe(10);
    expect(parseTaka('19.99')).toBe(1999); // 19.99*100 = 1998.9999… in floats
    expect(parseTaka('1.005')).toBeNull();
    expect(parseTaka('-5')).toBeNull();
    expect(parseTaka('abc')).toBeNull();
    expect(parseTaka('')).toBeNull();
  });
  it('formats paisa', () => {
    expect(formatTaka(240000)).toBe('৳2,400');
    expect(formatTaka(240050)).toBe('৳2,400.50');
    expect(formatTaka(-30000)).toBe('−৳300');
    expect(formatTaka(30000, { sign: true })).toBe('+৳300');
    expect(formatTaka(1850000, { bangla: true })).toBe('৳১৮,৫০০');
    expect(formatTaka(12_500_000, { compact: true })).toBe('৳1.25L');
    expect(formatTaka(2_450_000, { compact: true })).toBe('৳24.5k');
    expect(formatTaka(100, { decimals: 'always' })).toBe('৳1.00');
  });
  it('round-trips decimal strings', () => {
    expect(paisaToDecimalString(5)).toBe('0.05');
    expect(paisaToDecimalString(-123456)).toBe('-1234.56');
    for (const v of [0, 1, 99, 100, 123456789]) expect(parseTaka(paisaToDecimalString(v))).toBe(v);
  });
  it('rejects non-integer money', () => {
    expect(() => toPaisa(1.5)).toThrow();
    expect(toPaisa('42')).toBe(42);
    expect(sumPaisa([1, 2, 3])).toBe(6);
  });
  it('percent helpers', () => {
    expect(parsePercentToBp('33.33')).toBe(3333);
    expect(parsePercentToBp('100')).toBe(10000);
    expect(parsePercentToBp('100.01')).toBeNull();
    expect(basisPoints(1, 3)).toBe(3333);
    expect(basisPoints(5, 0)).toBe(10000);
  });
});
