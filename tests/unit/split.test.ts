import { describe, expect, it } from 'vitest';
import { computeAllocations, evenBasisPoints } from '../../src/lib/split';

const names = ['Al', 'Nusrat', 'Dhrubo', 'Pushpita', 'Joy', 'Samiha', 'Sumaiya', 'Dia'];
const members = names.map((id, i) => ({ id, sortOrder: i }));
const sum = (a: { share: number }[]) => a.reduce((s, x) => s + x.share, 0);

describe('split engine', () => {
  it('Joy pays ৳2,400 for eight: ৳300 each', () => {
    const a = computeAllocations({ amount: 240000, method: 'equal_all', members, paidBy: 'Joy' });
    expect(a).toHaveLength(8);
    expect(a.every((x) => x.share === 30000)).toBe(true);
  });
  it('only Al, Dhrubo, Joy, Dia pay ৳500 each for ৳2,000', () => {
    const a = computeAllocations({ amount: 200000, method: 'equal_selected', members, participants: ['Dia', 'Al', 'Joy', 'Dhrubo'] });
    expect(a.map((x) => x.memberId)).toEqual(['Al', 'Dhrubo', 'Joy', 'Dia']);
    expect(a.every((x) => x.share === 50000)).toBe(true);
  });
  it('remainders go to the first members and always sum exactly', () => {
    const a = computeAllocations({ amount: 100003, method: 'equal_all', members });
    expect(a.map((x) => x.share)).toEqual([12501, 12501, 12501, 12500, 12500, 12500, 12500, 12500]);
    for (let amt = 1; amt < 3000; amt += 7) expect(sum(computeAllocations({ amount: amt, method: 'equal_all', members }))).toBe(amt);
  });
  it('excludes withdrawn members from "everyone"', () => {
    const a = computeAllocations({ amount: 700, method: 'equal_all', members: members.map((m) => ({ ...m, withdrawn: m.id === 'Dia' })) });
    expect(a).toHaveLength(7);
    expect(a.every((x) => x.share === 100)).toBe(true);
  });
  it('percentages use largest remainder and sum exactly', () => {
    const a = computeAllocations({ amount: 100001, method: 'percentage', members, percent: [
      { memberId: 'Al', basisPoints: 3333 }, { memberId: 'Nusrat', basisPoints: 3333 }, { memberId: 'Dhrubo', basisPoints: 3334 }] });
    expect(sum(a)).toBe(100001);
    expect(a.find((x) => x.memberId === 'Dhrubo')!.share).toBe(33341); // 33340.33 floored + the single leftover paisa (largest remainder)
    expect(() => computeAllocations({ amount: 100, method: 'percentage', members, percent: [{ memberId: 'Al', basisPoints: 9999 }] })).toThrow(/100%/);
  });
  it('random percentage splits always add up', () => {
    for (let i = 0; i < 200; i++) {
      const pick = members.filter(() => Math.random() > 0.5);
      const ids = (pick.length ? pick : members).map((m) => m.id);
      const amount = 1 + Math.floor(Math.random() * 10_000_000);
      expect(sum(computeAllocations({ amount, method: 'percentage', members, percent: evenBasisPoints(ids) }))).toBe(amount);
    }
  });
  it('custom amounts must match exactly; duplicates and strangers rejected', () => {
    expect(() => computeAllocations({ amount: 1000, method: 'custom_amount', members, custom: [{ memberId: 'Al', amount: 999 }] })).toThrow();
    expect(() => computeAllocations({ amount: 1000, method: 'custom_amount', members, custom: [{ memberId: 'Al', amount: 500 }, { memberId: 'Al', amount: 500 }] })).toThrow(/twice/);
    expect(() => computeAllocations({ amount: 1000, method: 'custom_amount', members, custom: [{ memberId: 'Zed', amount: 1000 }] })).toThrow(/outside/);
    expect(computeAllocations({ amount: 1000, method: 'custom_amount', members, custom: [{ memberId: 'Al', amount: 1000 }, { memberId: 'Dia', amount: 0 }] })).toHaveLength(1);
  });
  it('personal expense charges one member', () => {
    expect(computeAllocations({ amount: 4500, method: 'personal', members, paidBy: 'Nusrat' })).toEqual([{ memberId: 'Nusrat', share: 4500 }]);
    expect(computeAllocations({ amount: 4500, method: 'personal', members, participants: ['Sumaiya'] })).toEqual([{ memberId: 'Sumaiya', share: 4500 }]);
    expect(() => computeAllocations({ amount: 4500, method: 'personal', members, participants: ['Al', 'Dia'] })).toThrow();
  });
  it('rejects zero, negative and fractional amounts', () => {
    for (const amount of [0, -1, 1.5]) expect(() => computeAllocations({ amount, method: 'equal_all', members })).toThrow();
  });
  it('even basis points always total 100%', () => {
    for (let n = 1; n <= 12; n++) expect(evenBasisPoints(names.slice(0, Math.min(n, 8))).reduce((s, x) => s + x.basisPoints, 0)).toBe(10000);
  });
});
