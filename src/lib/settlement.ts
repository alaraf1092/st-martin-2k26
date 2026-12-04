/**
 * Mirror of app.plan(): greedy minimum-transfer settlement.
 * Positive balance = should receive; negative = should pay.
 * The group fund takes part as the holder of its cash (balance = -fund cash).
 */
import type { Paisa } from './money';

export interface Party {
  id: string | null; // null = group fund
  name: string;
  balance: Paisa;
}

export interface Transfer {
  fromId: string | null;
  fromName: string;
  toId: string | null;
  toName: string;
  amount: Paisa;
}

export function planSettlement(members: Party[], fundCash: Paisa): Transfer[] {
  const parties = members.map((m) => ({ ...m }));
  parties.push({ id: null, name: 'Group fund', balance: -fundCash });
  const total = parties.reduce((s, p) => s + p.balance, 0);
  if (total !== 0) throw new Error(`Balances do not net to zero (${total}); ledger is inconsistent`);
  const out: Transfer[] = [];
  for (let guard = 0; guard < 100; guard++) {
    let c = -1;
    let d = -1;
    parties.forEach((p, i) => {
      if (p.balance > 0 && (c < 0 || p.balance > parties[c].balance)) c = i;
      if (p.balance < 0 && (d < 0 || p.balance < parties[d].balance)) d = i;
    });
    if (c < 0 || d < 0) break;
    const amount = Math.min(parties[c].balance, -parties[d].balance);
    out.push({ fromId: parties[d].id, fromName: parties[d].name, toId: parties[c].id, toName: parties[c].name, amount });
    parties[c].balance -= amount;
    parties[d].balance += amount;
  }
  return out;
}
