import { useState } from 'react';
import { ArrowRight, CheckCircle2, FileDown, Lock, Send, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { useTour } from '@/hooks/useSession';
import { useAction, useFigures, useMembers, usePlan, useSettlements, useSummary } from '@/hooks/data';
import { Badge, Button, Card, ConfirmDialog, Empty, Money, SectionTitle, Select, Skeleton, StatusBadge } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { loadReportData, settlementPdf } from '@/lib/exports';
import { errorMessage } from '@/lib/errors';
import { METHODS, METHOD_LABEL } from '@/lib/labels';
import { fmtDateTime, uuid } from '@/lib/utils';
import type { PaymentMethod, PlanLine } from '@/lib/types';

export default function Settlement() {
  const { tourId, tour, isAdmin, isSuperAdmin, locked } = useTour();
  const summary = useSummary(tourId);
  const figs = useFigures(tourId);
  const plan = usePlan(tourId);
  const history = useSettlements(tourId);
  const members = useMembers(tourId);
  const [pay, setPay] = useState<PlanLine | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [key, setKey] = useState(uuid);
  const [dialog, setDialog] = useState<null | 'finalize' | 'force' | 'reopen' | 'publish'>(null);
  const [pdf, setPdf] = useState(false);

  const record = useAction<PlanLine>((p) => supabase.rpc('record_settlement', {
    p_tour: tourId, p_from_member: p.from_member_id, p_to_member: p.to_member_id, p_amount_paisa: p.amount_paisa, p_method: method, p_idempotency_key: key,
  }), { success: 'Settlement recorded' });
  const publish = useAction<void>(() => supabase.rpc('publish_settlement', { p_tour: tourId, p_idempotency_key: key }), { success: 'Settlement published to the group', invalidate: [] });
  const finalize = useAction<{ reason: string; force: boolean }>(({ reason, force }) => supabase.rpc('finalize_tour', { p_tour: tourId, p_reason: reason || null, p_force: force }), { success: 'Books finalised and locked', invalidate: ['tour', 'summary', 'my_tours'] });
  const reopen = useAction<string>((reason) => supabase.rpc('reopen_tour', { p_tour: tourId, p_reason: reason }), { success: 'Books reopened', invalidate: ['tour', 'summary', 'my_tours'] });
  const name = (id: string | null) => (id ? members.data?.find((m) => m.id === id)?.display_name ?? '—' : 'Group fund');
  const s = summary.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-bold">Settlement</h1>
        <div className="flex gap-2">
          {locked ? <Badge tone="ok"><Lock className="h-3 w-3" />Finalised {tour.finalized_at && fmtDateTime(tour.finalized_at)}</Badge> : null}
          <Button size="sm" variant="secondary" loading={pdf} icon={<FileDown className="h-4 w-4" />} onClick={async () => { setPdf(true); try { settlementPdf(await loadReportData(tourId, isAdmin)); } catch (e) { toast.error(errorMessage(e)); } finally { setPdf(false); } }}>PDF</Button>
        </div>
      </div>

      {s ? (
        <Card>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[['Total collected', s.confirmed_collection_paisa], ['Paid from fund', s.fund_expenses_paisa], ['Paid by members', s.member_funded_expenses_paisa], ['Total allocated', s.confirmed_expenses_paisa],
              ['Reimbursed', s.reimbursements_paid_paisa], ['Refunded', s.refunds_paid_paisa], ['Surplus in fund', s.available_fund_paisa], ['Outstanding dues', s.outstanding_payments_paisa]].map(([l, v]) => (
              <div key={l as string}><dt className="text-xs muted">{l}</dt><dd className="font-display text-lg font-semibold"><Money paisa={v as number} /></dd></div>
            ))}
          </dl>
        </Card>
      ) : <Skeleton className="h-28 rounded-2xl" />}

      <Card>
        <SectionTitle>Suggested transfers</SectionTitle>
        <p className="mb-3 text-sm muted">The fewest transfers that bring every balance to zero. "Group fund" means the treasurer pays out from, or collects into, the fund.</p>
        {plan.isLoading ? <Skeleton className="h-24" /> : !plan.data?.length ? (
          <Empty icon={<CheckCircle2 />} title="Everyone is settled" body={locked ? 'The books are closed.' : isSuperAdmin ? 'You can finalise and lock the books now.' : undefined}
            action={isSuperAdmin && !locked ? <Button icon={<Lock className="h-4 w-4" />} onClick={() => setDialog('finalize')}>Finalise and lock</Button> : undefined} />
        ) : (
          <ul className="space-y-2">
            {plan.data.map((p, i) => (
              <li key={i} className="flex flex-wrap items-center gap-3 rounded-xl bg-[rgb(var(--surface-2))] p-3">
                <span className="font-semibold">{p.from_name}</span><ArrowRight className="h-4 w-4 muted" aria-label="pays" /><span className="font-semibold">{p.to_name}</span>
                <Money paisa={p.amount_paisa} className="ml-auto font-display text-lg font-bold" />
                {isAdmin && !locked && <Button size="sm" onClick={() => { setPay(p); setKey(uuid()); }}>Mark paid</Button>}
              </li>
            ))}
          </ul>
        )}
        {isAdmin && !locked && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" icon={<Send className="h-4 w-4" />} onClick={() => { setKey(uuid()); setDialog('publish'); }}>Publish to Telegram</Button>
            {isSuperAdmin && !!plan.data?.length && <Button variant="ghost" size="sm" onClick={() => setDialog('force')}>Finalise with open balances…</Button>}
          </div>
        )}
        {isSuperAdmin && locked && <Button className="mt-4" variant="secondary" icon={<Unlock className="h-4 w-4" />} onClick={() => setDialog('reopen')}>Reopen books</Button>}
      </Card>

      <Card>
        <SectionTitle>Per member</SectionTitle>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead><tr className="text-left muted"><th className="py-2 font-medium">Member</th><th className="text-right font-medium">Contributed</th><th className="text-right font-medium">Paid personally</th><th className="text-right font-medium">Final cost</th><th className="text-right font-medium">Result</th></tr></thead>
            <tbody className="divide-y hairline">
              {figs.data?.map((m) => (
                <tr key={m.member_id}>
                  <td className="py-2 font-medium">{m.display_name}</td><td className="text-right"><Money paisa={m.contributed_paisa} /></td><td className="text-right"><Money paisa={m.fronted_paisa} /></td>
                  <td className="text-right"><Money paisa={m.share_paisa} /></td>
                  <td className={`text-right font-semibold ${m.balance_paisa > 0 ? 'pos' : m.balance_paisa < 0 ? 'neg' : 'muted'}`}>{m.balance_paisa === 0 ? 'Settled' : m.balance_paisa > 0 ? <>Receives <Money paisa={m.balance_paisa} /></> : <>Pays <Money paisa={-m.balance_paisa} /></>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {!!history.data?.length && (
        <Card>
          <SectionTitle>Recorded settlements</SectionTitle>
          <ul className="divide-y hairline text-sm">
            {history.data.map((h) => <li key={h.id} className="flex items-center justify-between gap-2 py-2"><span>{name(h.from_member_id)} → {name(h.to_member_id)} · {METHOD_LABEL[h.method]} · {fmtDateTime(h.paid_at)}</span><span className="flex items-center gap-2"><Money paisa={h.amount_paisa} className="font-semibold" />{h.status === 'reversed' && <StatusBadge status="reversed" />}</span></li>)}
          </ul>
        </Card>
      )}

      <ConfirmDialog open={!!pay} onOpenChange={(o) => !o && setPay(null)} title="Record this transfer?" confirmLabel="Record as paid" loading={record.isPending}
        body={pay && (<div className="space-y-3"><p>{pay.from_name} paid {pay.to_name} <Money paisa={pay.amount_paisa} className="font-semibold" />. Only record it once the money has actually changed hands.</p>
          <Select aria-label="Method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>{METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select></div>)}
        onConfirm={async () => { try { await record.mutateAsync(pay!); setPay(null); } catch { /* toast */ } }} />
      <ConfirmDialog open={dialog === 'publish'} onOpenChange={(o) => !o && setDialog(null)} title="Publish the settlement?" confirmLabel="Publish" loading={publish.isPending}
        body="Sends the totals and the suggested transfers to the Telegram group and to members' phones." onConfirm={async () => { try { await publish.mutateAsync(); setDialog(null); } catch { /* toast */ } }} />
      <ConfirmDialog open={dialog === 'finalize'} onOpenChange={(o) => !o && setDialog(null)} title="Finalise and lock the books?" confirmLabel="Finalise" loading={finalize.isPending}
        body="No payment, expense or transfer can be added afterwards unless a super admin reopens the books with a reason." onConfirm={async (r) => { try { await finalize.mutateAsync({ reason: r, force: false }); setDialog(null); } catch { /* toast */ } }} />
      <ConfirmDialog open={dialog === 'force'} onOpenChange={(o) => !o && setDialog(null)} title="Finalise with open balances?" confirmLabel="Finalise anyway" danger requireReason loading={finalize.isPending}
        body="Use this only if the group agreed to leave the remaining balances as they are." onConfirm={async (r) => { try { await finalize.mutateAsync({ reason: r, force: true }); setDialog(null); } catch { /* toast */ } }} />
      <ConfirmDialog open={dialog === 'reopen'} onOpenChange={(o) => !o && setDialog(null)} title="Reopen the books?" confirmLabel="Reopen" requireReason loading={reopen.isPending}
        body="Reopening is recorded in the audit log with your reason." onConfirm={async (r) => { try { await reopen.mutateAsync(r); setDialog(null); } catch { /* toast */ } }} />
    </div>
  );
}
