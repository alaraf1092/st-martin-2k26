import { describe, expect, it } from 'vitest';
import { planSettlement } from '../../src/lib/settlement';

describe('settlement plan', () => {
  it('fund refunds members after the tour', () => {
    const plan = planSettlement([{ id: 'a', name: 'A', balance: 500 }, { id: 'b', name: 'B', balance: 300 }], 800);
    expect(plan).toEqual([
      { fromId: null, fromName: 'Group fund', toId: 'a', toName: 'A', amount: 500 },
      { fromId: null, fromName: 'Group fund', toId: 'b', toName: 'B', amount: 300 },
    ]);
  });
  it('members pay each other when the fund is empty (A receives 500, B pays 300, C pays 200)', () => {
    const plan = planSettlement([{ id: 'a', name: 'A', balance: 500 }, { id: 'b', name: 'B', balance: -300 }, { id: 'c', name: 'C', balance: -200 }], 0);
    expect(plan.map((p) => `${p.fromName}->${p.toName}:${p.amount}`)).toEqual(['B->A:300', 'C->A:200']);
  });
  it('random balances settle to zero in at most n transfers', () => {
    for (let t = 0; t < 300; t++) {
      const n = 2 + Math.floor(Math.random() * 8);
      const bal = Array.from({ length: n }, () => Math.floor(Math.random() * 200000) - 100000);
      const fund = Math.max(0, bal.reduce((s, b) => s + b, 0));
      // make the system consistent: Σ member balances = fund cash
      const diff = bal.reduce((s, b) => s + b, 0) - fund;
      bal[0] -= diff;
      const parties = bal.map((b, i) => ({ id: String(i), name: `M${i}`, balance: b }));
      const plan = planSettlement(parties, fund);
      expect(plan.length).toBeLessThanOrEqual(n);
      const net = new Map<string | null, number>(parties.map((p) => [p.id, p.balance]));
      net.set(null, -fund);
      for (const p of plan) { net.set(p.fromId, net.get(p.fromId)! + p.amount); net.set(p.toId, net.get(p.toId)! - p.amount); expect(p.amount).toBeGreaterThan(0); }
      expect([...net.values()].every((v) => v === 0)).toBe(true);
    }
  });
  it('detects an inconsistent ledger', () => {
    expect(() => planSettlement([{ id: 'a', name: 'A', balance: 10 }], 0)).toThrow(/inconsistent/);
  });
});
