import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { useTour } from '@/hooks/useSession';
import { useAction, useExpenses, useMembers, usePayments } from '@/hooks/data';
import { Badge, Button, Card, ConfirmDialog, Empty, LoadingList, Money, SectionTitle } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { signedUrl } from '@/lib/storage';
import { errorMessage } from '@/lib/errors';
import { METHOD_LABEL } from '@/lib/labels';
import { fmtDateTime } from '@/lib/utils';

export default function Approvals() {
  const { tourId, isAdmin } = useTour();
  const payments = usePayments(tourId);
  const expenses = useExpenses(tourId);
  const members = useMembers(tourId);
  const [reject, setReject] = useState<{ kind: 'payment' | 'expense'; id: string } | null>(null);
  const verify = useAction<{ p_payment: string; p_action: string; p_reason?: string }>((a) => supabase.rpc('verify_payment', a), { success: 'Done' });
  const approve = useAction<{ p_expense: string }>((a) => supabase.rpc('approve_expense', a), { success: 'Expense approved' });
  const rejectExp = useAction<{ p_expense: string; p_reason: string }>((a) => supabase.rpc('reject_expense', a), { success: 'Claim rejected' });
  const name = (id: string | null) => members.data?.find((m) => m.id === id)?.display_name ?? '—';
  const pendingP = (payments.data ?? []).filter((p) => p.status === 'pending');
  const pendingE = (expenses.data ?? []).filter((e) => e.status === 'pending');
  const planned = (expenses.data ?? []).filter((e) => e.status === 'planned');

  async function open(bucket: 'payment-proofs' | 'receipts', path: string) {
    try { window.open(await signedUrl(bucket, path), '_blank', 'noopener'); } catch (e) { toast.error(errorMessage(e)); }
  }
  if (!isAdmin) return <Card><p>Only the treasurer or a super admin can approve items.</p></Card>;

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold">Approvals</h1>
      <Card>
        <SectionTitle>Payments to verify <Badge tone={pendingP.length ? 'warn' : 'ok'}>{pendingP.length}</Badge></SectionTitle>
        <p className="mb-2 text-sm muted">Check each transaction ID in your bKash / Nagad / Rocket or bank app before confirming. Confirmed payments update the fund for everyone instantly.</p>
        {payments.isLoading ? <LoadingList rows={2} /> : pendingP.length ? (
          <ul className="divide-y hairline">
            {pendingP.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{name(p.member_id)} · <Money paisa={p.amount_paisa} /></p>
                  <p className="text-sm muted">{METHOD_LABEL[p.method]}{p.transaction_ref ? ` · ${p.transaction_ref}` : ''} · {fmtDateTime(p.paid_at)}</p>
                  {p.notes && <p className="text-sm">{p.notes}</p>}
                  {p.proof_path && <button type="button" className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-[rgb(var(--accent))]" onClick={() => open('payment-proofs', p.proof_path!)}><FileText className="h-4 w-4" />View proof</button>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setReject({ kind: 'payment', id: p.id })}>Reject</Button>
                  <Button size="sm" loading={verify.isPending && verify.variables?.p_payment === p.id} onClick={() => verify.mutate({ p_payment: p.id, p_action: 'confirm' })}>Confirm</Button>
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty icon={<CheckCircle2 />} title="No payments waiting" />}
      </Card>
      <Card>
        <SectionTitle>Expense claims <Badge tone={pendingE.length ? 'warn' : 'ok'}>{pendingE.length}</Badge></SectionTitle>
        {pendingE.length ? (
          <ul className="divide-y hairline">
            {pendingE.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{e.title} · <Money paisa={e.amount_paisa} /></p>
                  <p className="text-sm muted">Paid by {name(e.paid_by_member_id)} · {fmtDateTime(e.spent_at)}</p>
                  {e.receipt_path && <button type="button" className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-[rgb(var(--accent))]" onClick={() => open('receipts', e.receipt_path!)}><FileText className="h-4 w-4" />View receipt</button>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setReject({ kind: 'expense', id: e.id })}>Reject</Button>
                  <Button size="sm" loading={approve.isPending && approve.variables?.p_expense === e.id} onClick={() => approve.mutate({ p_expense: e.id })}>Approve</Button>
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty icon={<CheckCircle2 />} title="No claims waiting" />}
      </Card>
      {planned.length > 0 && (
        <Card>
          <SectionTitle>Planned & committed</SectionTitle>
          <ul className="divide-y hairline">
            {planned.map((e) => (
              <li key={e.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1"><p className="font-semibold">{e.title} · <Money paisa={e.amount_paisa} /></p><p className="text-sm muted">{e.is_committed ? 'Committed, unpaid' : 'Upcoming'}</p></div>
                <Button size="sm" variant="secondary" onClick={() => approve.mutate({ p_expense: e.id })}>Mark paid from fund</Button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm muted">Paid personally by someone? <Link to="/activity" className="font-semibold text-[rgb(var(--accent))]">Open it in Activity</Link> to choose who paid.</p>
        </Card>
      )}
      <ConfirmDialog open={!!reject} onOpenChange={(o) => !o && setReject(null)} title={reject?.kind === 'payment' ? 'Reject this payment?' : 'Reject this claim?'} confirmLabel="Reject" danger requireReason
        loading={verify.isPending || rejectExp.isPending} body="The member sees the reason. Nothing is added to the ledger."
        onConfirm={async (reason) => {
          try {
            if (reject?.kind === 'payment') await verify.mutateAsync({ p_payment: reject.id, p_action: 'reject', p_reason: reason });
            else if (reject) await rejectExp.mutateAsync({ p_expense: reject.id, p_reason: reason });
            setReject(null);
          } catch { /* toast shown */ }
        }} />
    </div>
  );
}
