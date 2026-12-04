/**
 * Client mirror of app.compute_allocations (supabase/migrations/..._finance.sql).
 * Used for live previews only — the database recomputes and is authoritative.
 * Cross-checked against the SQL implementation in tests/db/finance.test.ts.
 */
import type { Paisa } from './money';

export type SplitMethod = 'equal_all' | 'equal_selected' | 'custom_amount' | 'percentage' | 'personal';

export interface SplitMember {
  id: string;
  sortOrder: number;
  withdrawn?: boolean;
}

export interface SplitInput {
  amount: Paisa;
  method: SplitMethod;
  members: SplitMember[];
  paidBy?: string | null;
  participants?: string[];
  custom?: { memberId: string; amount: Paisa }[];
  percent?: { memberId: string; basisPoints: number }[];
}

export interface Allocation {
  memberId: string;
  share: Paisa;
  basisPoints?: number;
}

export class SplitError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

function byOrder(a: SplitMember, b: SplitMember) {
  return a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function equal(amount: Paisa, ids: string[]): Allocation[] {
  const n = ids.length;
  if (n === 0) throw new SplitError('invalid_participants', 'There are no participants to split between');
  const base = Math.trunc(amount / n);
  const rem = amount % n;
  return ids.map((memberId, i) => ({ memberId, share: base + (i < rem ? 1 : 0) }));
}

export function computeAllocations(input: SplitInput): Allocation[] {
  const { amount, method, members } = input;
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new SplitError('invalid_amount', 'Amount must be greater than zero');
  const sorted = [...members].sort(byOrder);
  const known = new Map(sorted.map((m) => [m.id, m]));

  switch (method) {
    case 'equal_all':
      return equal(amount, sorted.filter((m) => !m.withdrawn).map((m) => m.id));
    case 'equal_selected': {
      const set = new Set(input.participants ?? []);
      const ids = sorted.filter((m) => set.has(m.id)).map((m) => m.id);
      if (set.size === 0 || ids.length !== set.size) throw new SplitError('invalid_participants', 'Choose at least one valid participant');
      return equal(amount, ids);
    }
    case 'personal': {
      const parts = input.participants ?? [];
      if (parts.length > 1) throw new SplitError('invalid_participants', 'A personal expense belongs to exactly one member');
      const id = parts[0] ?? input.paidBy ?? null;
      if (!id || !known.has(id)) throw new SplitError('invalid_participants', 'Choose the member this personal expense belongs to');
      return [{ memberId: id, share: amount }];
    }
    case 'custom_amount': {
      const rows = input.custom ?? [];
      if (rows.length === 0) throw new SplitError('invalid_split', 'Enter an amount for at least one member');
      const seen = new Set<string>();
      let sum = 0;
      for (const r of rows) {
        if (!Number.isSafeInteger(r.amount) || r.amount < 0) throw new SplitError('invalid_split', 'Custom amounts must be whole, non-negative paisa values');
        if (seen.has(r.memberId)) throw new SplitError('invalid_split', 'A member appears twice in the split');
        if (!known.has(r.memberId)) throw new SplitError('invalid_participants', 'Split contains a member outside this tour');
        seen.add(r.memberId);
        sum += r.amount;
      }
      if (sum !== amount) throw new SplitError('allocation_mismatch', `Custom amounts add up to ${sum} but the expense is ${amount}`);
      return rows.filter((r) => r.amount > 0).map((r) => ({ memberId: r.memberId, share: r.amount }));
    }
    case 'percentage': {
      const rows = input.percent ?? [];
      if (rows.length === 0) throw new SplitError('invalid_split', 'Enter a percentage for at least one member');
      const seen = new Set<string>();
      let total = 0;
      for (const r of rows) {
        if (!Number.isInteger(r.basisPoints) || r.basisPoints < 0 || r.basisPoints > 10000)
          throw new SplitError('invalid_split', 'Percentages must be between 0 and 100 with at most two decimals');
        if (seen.has(r.memberId)) throw new SplitError('invalid_split', 'A member appears twice in the split');
        if (!known.has(r.memberId)) throw new SplitError('invalid_participants', 'Split contains a member outside this tour');
        seen.add(r.memberId);
        total += r.basisPoints;
      }
      if (total !== 10000) throw new SplitError('allocation_mismatch', `Percentages add up to ${total / 100}% instead of 100%`);
      const parts = rows
        .filter((r) => r.basisPoints > 0)
        .map((r) => {
          const raw = amount * r.basisPoints; // safe: amount <= 1e8, bp <= 1e4
          return { memberId: r.memberId, bp: r.basisPoints, fl: Math.trunc(raw / 10000), frac: raw % 10000, so: known.get(r.memberId)!.sortOrder };
        });
      let leftover = amount - parts.reduce((s, p) => s + p.fl, 0);
      const ranked = [...parts].sort((a, b) => b.frac - a.frac || a.so - b.so || (a.memberId < b.memberId ? -1 : 1));
      const bonus = new Set<string>();
      for (const p of ranked) {
        if (leftover <= 0) break;
        bonus.add(p.memberId);
        leftover--;
      }
      return parts.map((p) => ({ memberId: p.memberId, share: p.fl + (bonus.has(p.memberId) ? 1 : 0), basisPoints: p.bp }));
    }
    default:
      throw new SplitError('invalid_split', 'Unknown split method');
  }
}

/** Even percentage split in basis points that always sums to 10000. */
export function evenBasisPoints(ids: string[]): { memberId: string; basisPoints: number }[] {
  const n = ids.length;
  if (!n) return [];
  const base = Math.trunc(10000 / n);
  const rem = 10000 % n;
  return ids.map((memberId, i) => ({ memberId, basisPoints: base + (i < rem ? 1 : 0) }));
}
