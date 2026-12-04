import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, FileText, History } from 'lucide-react';
import { toast } from 'sonner';
import { useTour } from '@/hooks/useSession';
import {
  useAction, useAllocations, useAudit, useCategories, useDisbursements, useExpenses, useLedger, useMembers, usePaymentFeed, usePayments, useSettlements,
} from '@/hooks/data';
import { Button, Card, ConfirmDialog, Empty, ErrorBox, Input, LoadingList, Money, Row, Segmented, Select, Sheet, StatusBadge } from '@/components/ui';
import { FeedRow, useFeed, type FeedItem } from '@/components/feed';
import { supabase } from '@/lib/supabase';
import { signedUrl } from '@/lib/storage';
import { errorMessage } from '@/lib/errors';
import { ENTRY_LABEL, METHOD_LABEL, SPLIT_LABEL } from '@/lib/labels';
import { dayKey, fmtDate, fmtDateTime } from '@/lib/utils';

type Tab = 'all' | 'payment' | 'expense' | 'payout' | 'ledger';

export default function Activity() {
  const { tourId, isAdmin, me, locked } = useTour();
  const nav = useNavigate();
  const members = useMembers(tourId);
  const feedQ = usePaymentFeed(tourId);
  const payments = usePayments(tourId);
  const expenses = useExpenses(tourId);
  const allocs = useAllocations(tourId);
  const cats = useCategories(tourId);
  const disb = useDisbursements(tourId);
  const sett = useSettlements(tourId);
  const ledger = useLedger(tourId);
  const audit = useAudit(tourId, isAdmin);
  const items = useFeed({ payments: feedQ.data, expenses: expenses.data, disbursements: disb.data, settlements: sett.data, members: members.data });

  const [tab, setTab] = useState<Tab>('all');
  const [q, setQ] = useState('');
  const [member, setMember] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [method, setMethod] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [open, setOpen] = useState<FeedItem | null>(null);
  const [confirm, setConfirm] = useState<null | 'reverse' | 'cancel'>(null);

  const filtered = useMemo(() => items.filter((i) =>
    (tab === 'all' || (tab === 'payment' && i.kind === 'payment') || (tab === 'expense' && i.kind === 'expense') || (tab === 'payout' && (i.kind === 'disbursement' || i.kind === 'settlement')))
    && (!q || i.searchText.includes(q.toLowerCase()) || String(i.amount / 100).includes(q))
    && (!member || i.memberIds.includes(member) || (i.kind === 'expense' && allocs.data?.some((a) => a.expense_id === i.id.slice(1) && a.member_id === member)))
    && (!status || i.status === status)
    && (!category || i.categoryId === category)
    && (!method || i.method === method)
    && (!from || dayKey(i.at) >= from) && (!to || dayKey(i.at) <= to)), [items, tab, q, member, status, category, method, from, to, allocs.data]);

  const groups = useMemo(() => {
    const g = new Map<string, FeedItem[]>();
    for (const i of filtered) { const k = dayKey(i.at); g.set(k, [...(g.get(k) ?? []), i]); }
    return [...g.entries()];
  }, [filtered]);

  const name = (id: string | null) => (id ? members.data?.find((m) => m.id === id)?.display_name ?? '—' : 'Group fund');
  const rawId = open?.id.slice(1) ?? '';
  const exp = open?.kind === 'expense' ? expenses.data?.find((e) => e.id === rawId) : undefined;
  const pay = open?.kind === 'payment' ? payments.data?.find((p) => p.id === rawId) : undefined;
  const history = (audit.data ?? []).filter((a) => a.record_id === rawId);

  const reverse = useAction<{ fn: string; args: Record<string, unknown> }>(({ fn, args }) => supabase.rpc(fn, args), { success: 'Reversed — balances updated for everyone' });
  const cancel = useAction<{ fn: string; args: Record<string, unknown> }>(({ fn, args }) => supabase.rpc(fn, args), { success: 'Withdrawn' });

  async function doReverse(reason: string) {
    if (!open) return;
    const map = { payment: ['reverse_payment', 'p_payment'], expense: ['reverse_expense', 'p_expense'], disbursement: ['reverse_disbursement', 'p_disbursement'], settlement: ['reverse_settlement', 'p_settlement'] } as const;
    const [fn, arg] = map[open.kind];
    try { await reverse.mutateAsync({ fn, args: { [arg]: rawId, p_reason: reason } }); setConfirm(null); setOpen(null); } catch { /* toast shown */ }
  }
  async function doCancel() {
    if (!open) return;
    try {
      await cancel.mutateAsync(open.kind === 'payment' ? { fn: 'cancel_pending_payment', args: { p_payment: rawId } } : { fn: 'cancel_expense', args: { p_expense: rawId } });
      setConfirm(null); setOpen(null);
    } catch { /* toast shown */ }
  }
  async function openFile(bucket: 'receipts' | 'payment-proofs', path: string) {
    try { window.open(await signedUrl(bucket, path), '_blank', 'noopener'); } catch (e) { toast.error(errorMessage(e)); }
  }

  const loading = feedQ.isLoading || expenses.isLoading;
  const canReverse = isAdmin && !locked && open && ['confirmed', 'approved', 'completed'].includes(open.status);
  const canCancel = !locked && open && ((open.kind === 'payment' && open.status === 'pending' && (pay?.member_id === me.id || isAdmin)) ||
    (open.kind === 'expense' && (open.status === 'planned' ? isAdmin : open.status === 'pending' && (exp?.paid_by_member_id === me.id || isAdmin))));

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold">Activity</h1>
      <Segmented label="Show" value={tab} onChange={setTab} options={[
        { value: 'all', label: 'All' }, { value: 'payment', label: 'Payments' }, { value: 'expense', label: 'Expenses' }, { value: 'payout', label: 'Payouts & settlements' }, { value: 'ledger', label: 'Ledger' },
      ]} />
      {tab !== 'ledger' && (
        <Card className="space-y-3 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 muted" aria-hidden />
            <Input aria-label="Search" placeholder="Search title, vendor, member, amount, reference…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            <Select aria-label="Member" value={member} onChange={(e) => setMember(e.target.value)}><option value="">All members</option>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select>
            <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option>{['confirmed', 'approved', 'pending', 'planned', 'rejected', 'reversed', 'completed'].map((s) => <option key={s} value={s}>{s}</option>)}</Select>
            <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{cats.data?.filter((c) => !c.parent_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
            <Select aria-label="Method" value={method} onChange={(e) => setMethod(e.target.value)}><option value="">Any method</option>{Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
            <Input aria-label="From date" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <Input aria-label="To date" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </Card>
      )}

      {tab === 'ledger' ? (
        <Card>
          <p className="mb-2 text-sm muted">Every confirmed movement of money. Entries are never edited or deleted — mistakes are fixed with reversal entries.</p>
          {ledger.error ? <ErrorBox error={ledger.error} /> : !ledger.data?.length ? <Empty title="The ledger is empty" /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead><tr className="text-left muted"><th className="py-2 font-medium">When</th><th className="font-medium">Entry</th><th className="font-medium">Account</th><th className="text-right font-medium">Amount</th></tr></thead>
                <tbody className="divide-y hairline">
                  {ledger.data.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 pr-2 whitespace-nowrap">{fmtDateTime(l.created_at)}</td>
                      <td className="pr-2">{ENTRY_LABEL[l.entry_type]}{l.is_reversal && <span className="ml-1 neg">(reversal)</span>}<span className="block text-xs muted">{l.memo}</span></td>
                      <td className="pr-2">{l.account === 'fund' ? 'Group fund' : name(l.member_id)}</td>
                      <td className={`text-right money font-semibold ${l.amount_paisa > 0 ? 'pos' : ''}`}><Money paisa={l.amount_paisa} sign /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : loading ? <Card><LoadingList rows={6} /></Card> : !filtered.length ? (
        <Card><Empty icon={<Search />} title={items.length ? 'Nothing matches these filters' : 'Nothing recorded yet'} body={items.length ? 'Clear a filter or search for something else.' : 'Payments and expenses appear here as soon as they are submitted.'} /></Card>
      ) : (
        <div className="space-y-4">
          {groups.map(([day, list]) => (
            <Card key={day} className="py-1">
              <p className="pt-2 text-xs font-semibold muted">{fmtDate(list[0].at, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
              <div className="divide-y hairline">{list.map((i) => <FeedRow key={i.id} item={i} onClick={() => setOpen(i)} />)}</div>
            </Card>
          ))}
        </div>
      )}

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={open?.title ?? ''} description={open ? fmtDateTime(open.at) : undefined} wide
        footer={(canReverse || canCancel || (exp && isAdmin && exp.status === 'approved' && !locked)) ? (
          <div className="flex flex-wrap gap-2 pb-1">
            {exp && isAdmin && exp.status === 'approved' && !locked && <Button variant="secondary" onClick={() => nav(`/add/expense?correct=${exp.id}`)}>Correct</Button>}
            {canCancel && <Button variant="secondary" onClick={() => setConfirm('cancel')}>{open?.status === 'planned' ? 'Remove' : 'Withdraw'}</Button>}
            {canReverse && <Button variant="danger" onClick={() => setConfirm('reverse')}>Reverse</Button>}
          </div>
        ) : undefined}>
        {open && (
          <div className="space-y-4">
            <div className="flex items-center justify-between"><Money paisa={open.amount} className="font-display text-3xl font-bold" /><StatusBadge status={open.status} /></div>
            {exp && (
              <>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="muted">Category</dt><dd>{cats.data?.find((c) => c.id === exp.category_id)?.name}{exp.subcategory_id ? ` › ${cats.data?.find((c) => c.id === exp.subcategory_id)?.name}` : ''}</dd></div>
                  <div><dt className="muted">Paid by</dt><dd>{exp.payment_source === 'group_fund' ? 'Group fund' : name(exp.paid_by_member_id)}</dd></div>
                  <div><dt className="muted">Split</dt><dd>{SPLIT_LABEL[exp.split_method]}</dd></div>
                  {exp.vendor && <div><dt className="muted">Vendor</dt><dd>{exp.vendor}</dd></div>}
                  {exp.location && <div><dt className="muted">Location</dt><dd>{exp.location}</dd></div>}
                  {exp.transaction_ref && <div><dt className="muted">Reference</dt><dd>{exp.transaction_ref}</dd></div>}
                  {exp.supersedes_id && <div><dt className="muted">Corrects</dt><dd>an earlier entry</dd></div>}
                  {(exp.reversal_reason || exp.rejection_reason) && <div className="col-span-2"><dt className="muted">Reason</dt><dd>{exp.reversal_reason ?? exp.rejection_reason}</dd></div>}
                </dl>
                {exp.description && <p className="text-sm">{exp.description}</p>}
                {exp.receipt_path && <Button size="sm" variant="secondary" icon={<FileText className="h-4 w-4" />} onClick={() => openFile('receipts', exp.receipt_path!)}>View receipt</Button>}
                <div>
                  <p className="mb-1 text-sm font-semibold">Shares</p>
                  <div className="divide-y hairline">
                    {allocs.data?.filter((a) => a.expense_id === exp.id).map((a) => <Row key={a.member_id} title={name(a.member_id)} right={<Money paisa={a.share_paisa} className="font-semibold" />} className="py-2" />)}
                  </div>
                </div>
              </>
            )}
            {open.kind === 'payment' && (
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="muted">Member</dt><dd>{name(open.memberIds[0])}</dd></div>
                <div><dt className="muted">Method</dt><dd>{open.method ? METHOD_LABEL[open.method as keyof typeof METHOD_LABEL] : ''}</dd></div>
                {pay?.transaction_ref && <div><dt className="muted">Transaction ID</dt><dd>{pay.transaction_ref}</dd></div>}
                {pay?.verified_at && <div><dt className="muted">Verified</dt><dd>{fmtDateTime(pay.verified_at)}</dd></div>}
                {(pay?.rejection_reason || pay?.reversal_reason) && <div className="col-span-2"><dt className="muted">Reason</dt><dd>{pay.rejection_reason ?? pay.reversal_reason}</dd></div>}
                {pay?.proof_path && <div className="col-span-2"><Button size="sm" variant="secondary" icon={<FileText className="h-4 w-4" />} onClick={() => openFile('payment-proofs', pay.proof_path!)}>View proof</Button></div>}
                {!pay && <p className="col-span-2 text-xs muted">Transaction details and proof are visible only to the payer and the treasurer.</p>}
              </dl>
            )}
            {isAdmin && history.length > 0 && (
              <div>
                <p className="mb-1 flex items-center gap-1 text-sm font-semibold"><History className="h-4 w-4" />Audit history</p>
                <ul className="space-y-1.5 text-sm">
                  {history.map((h) => (
                    <li key={h.id} className="rounded-lg bg-[rgb(var(--surface-2))] p-2">
                      <span className="font-medium">{h.action}</span> · {fmtDateTime(h.created_at)}
                      {h.old_value?.status && h.new_value?.status && h.old_value.status !== h.new_value.status && <> · {h.old_value.status} → {h.new_value.status}</>}
                      {h.reason && <span className="block muted">“{h.reason}”</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Sheet>
      <ConfirmDialog open={confirm === 'reverse'} onOpenChange={(o) => !o && setConfirm(null)} title="Reverse this record?" confirmLabel="Reverse" danger requireReason loading={reverse.isPending}
        body="A reversal entry cancels its effect on every balance. The original stays visible in the history and the group is notified." onConfirm={doReverse} />
      <ConfirmDialog open={confirm === 'cancel'} onOpenChange={(o) => !o && setConfirm(null)} title="Remove this item?" confirmLabel="Remove" danger loading={cancel.isPending}
        body="It was never added to the ledger, so no balance changes." onConfirm={doCancel} />
    </div>
  );
}
