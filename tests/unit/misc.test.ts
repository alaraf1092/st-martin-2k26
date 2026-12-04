import { describe, expect, it } from 'vitest';
import { computeCountdown } from '../../src/hooks/useCountdown';
import { csvEscape } from '../../src/lib/exports';
import { errorMessage } from '../../src/lib/errors';
import { dayKey, fromLocalInput, toLocalInput } from '../../src/lib/utils';

describe('countdown', () => {
  const dep = '2027-01-10T06:00:00+06:00';
  const ret = '2027-01-13T22:00:00+06:00';
  it('before, during and after', () => {
    const before = computeCountdown(dep, ret, new Date('2027-01-08T05:58:57+06:00').getTime());
    expect(before).toEqual({ phase: 'before', days: 2, hours: 0, minutes: 1, seconds: 3 });
    expect(computeCountdown(dep, ret, new Date('2027-01-11T00:00:00+06:00').getTime()).phase).toBe('during');
    expect(computeCountdown(dep, ret, new Date('2027-01-14T00:00:00+06:00').getTime()).phase).toBe('after');
    expect(computeCountdown(null, null).phase).toBe('unset');
  });
});

describe('dates are Asia/Dhaka', () => {
  it('day keys and local inputs use UTC+6', () => {
    expect(dayKey('2026-12-04T19:00:00Z')).toBe('2026-12-05');
    expect(toLocalInput('2026-12-04T19:00:00Z')).toBe('2026-12-05T01:00');
    expect(fromLocalInput('2026-12-05T01:00')).toBe('2026-12-04T19:00:00.000Z');
  });
});

describe('exports & errors', () => {
  it('CSV escaping neutralises formula injection', () => {
    expect(csvEscape('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape(null)).toBe('');
  });
  it('maps database errors to readable messages', () => {
    expect(errorMessage({ code: 'P0001', message: 'The group fund has ৳10' })).toBe('The group fund has ৳10');
    expect(errorMessage({ code: '42501', message: 'permission denied' })).toMatch(/permission/);
    expect(errorMessage(new TypeError('Failed to fetch'))).toMatch(/Nothing was saved/);
  });
});
