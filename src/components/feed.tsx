import { useMemo } from 'react';
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Receipt, Undo2 } from 'lucide-react';
import type { Disbursement, Expense, FeedPayment, Member, Settlement } from '@/lib/types';
import { METHOD_LABEL } from '@/lib/labels';
import { Money, StatusBadge } from './ui';
import { fmtDateTime, relativeTime } from '@/lib/utils';

export interface FeedItem {
  id: string;
  kind: 'payment' | 'expense' | 'disbursement' | 'settlement';
  at: string;
  title: string;
  subtitle: string;
  amount: number;
  direction: 'in' | 'out' | 'move';
  status: string;
  memberIds: string[];
  searchText: string;
  method?: string;
  categoryId?: string;
}

export function useFeed(args: { payments?: FeedPayment[]; expenses?: Expense[]; disbursements?: Disbursement[]; settlements?: Settlement[]; members?: Member[] }): FeedItem[] {
  const { payments, expenses, disbursements, settlements, members } = args;
  return useMemo(() => {
    const name = new Map((members ?? []).map((m) => [m.id, m.display_name]));
    const n = (id: string | null) => (id ? name.get(id) ?? 'Member' : 'Group fund');
    const items: FeedItem[] = [];
    for (const p of payments ?? []) items.push({
      id: 'p' + p.id, kind: 'payment', at: p.paid_at, title: `${n(p.member_id)} paid`, subtitle: METHOD_LABEL[p.method],
      amount: p.amount_paisa, direction: 'in', status: p.status, memberIds: [p.member_id], method: p.method,
      searchText: `${n(p.member_id)} ${p.method} payment contribution`.toLowerCase(),
    });
    for (const e of expenses ?? []) items.push({
      id: 'e' + e.id, kind: 'expense', at: e.spent_at, title: e.title,
      subtitle: `${e.payment_source === 'group_fund' ? 'Group fund' : `Paid by ${n(e.paid_by_member_id)}`}${e.vendor ? ` · ${e.vendor}` : ''}`,
      amount: e.amount_paisa, direction: 'out', status: e.status, memberIds: e.paid_by_member_id ? [e.paid_by_member_id] : [], categoryId: e.category_id,
      searchText: `${e.title} ${e.vendor ?? ''} ${e.location ?? ''} ${e.transaction_ref ?? ''} ${n(e.paid_by_member_id)}`.toLowerCase(),
    });
    for (const d of disbursements ?? []) items.push({
      id: 'd' + d.id, kind: 'disbursement', at: d.paid_at, title: `${d.kind === 'refund' ? 'Refund' : 'Reimbursement'} to ${n(d.member_id)}`,
      subtitle: METHOD_LABEL[d.method], amount: d.amount_paisa, direction: 'out', status: d.status, memberIds: [d.member_id], method: d.method,
      searchText: `${d.kind} ${n(d.member_id)} ${d.reference ?? ''}`.toLowerCase(),
    });
    for (const s of settlements ?? []) items.push({
      id: 's' + s.id, kind: 'settlement', at: s.paid_at, title: `${n(s.from_member_id)} → ${n(s.to_member_id)}`, subtitle: 'Settlement',
      amount: s.amount_paisa, direction: 'move', status: s.status, memberIds: [s.from_member_id, s.to_member_id].filter(Boolean) as string[], method: s.method,
      searchText: `settlement ${n(s.from_member_id)} ${n(s.to_member_id)}`.toLowerCase(),
    });
    return items.sort((a, b) => b.at.localeCompare(a.at));
  }, [payments, expenses, disbursements, settlements, members]);
}

const ICON = { payment: ArrowDownLeft, expense: Receipt, disbursement: ArrowUpRight, settlement: ArrowLeftRight };

export function FeedRow({ item, onClick }: { item: FeedItem; onClick?: () => void }) {
  const Icon = item.status === 'reversed' ? Undo2 : ICON[item.kind];
  const dim = item.status === 'reversed' || item.status === 'rejected';
  const Comp: any = onClick ? 'button' : 'div';
  return (
    <Comp onClick={onClick} className={`flex w-full items-center gap-3 py-3 text-left ${onClick ? '-mx-2 rounded-xl px-2 hover:bg-[rgb(var(--surface-2))]' : ''}`}>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${item.direction === 'in' ? 'bg-seagrass/15 pos' : item.direction === 'out' ? 'bg-coral/10 neg' : 'bg-lagoon/15 text-[rgb(var(--accent))]'}`}>
        <Icon className="h-[18px] w-[18px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className={`truncate font-medium ${dim ? 'line-through opacity-60' : ''}`}>{item.title}</p>
        <p className="truncate text-sm muted" title={fmtDateTime(item.at)}>{item.subtitle} · {relativeTime(item.at)}</p>
      </div>
      <div className="shrink-0 text-right">
        <Money paisa={item.amount} className={`block font-semibold ${dim ? 'opacity-50 line-through' : item.direction === 'in' ? 'pos' : ''}`} sign={false} />
        {item.status !== 'confirmed' && item.status !== 'approved' && item.status !== 'completed' && <StatusBadge status={item.status} />}
      </div>
    </Comp>
  );
}
