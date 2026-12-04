import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTour } from '@/hooks/useSession';
import { useAction, useFigures, useMembers, useSummary } from '@/hooks/data';
import { useOnline } from '@/hooks/useOnline';
import { Button, Card, Field, Input, Money, MoneyInput, Segmented, Select, Textarea } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { formatTaka, parseTaka } from '@/lib/money';
import { METHODS, METHOD_LABEL } from '@/lib/labels';
import { uuid } from '@/lib/utils';
import type { PaymentMethod } from '@/lib/types';

type Kind = 'reimbursement' | 'refund' | 'settlement';

export default function TransferForm() {
  const { tourId, isAdmin, locked } = useTour();
  const nav = useNavigate();
  const online = useOnline();
  const [params] = useSearchParams();
  const members = useMembers(tourId);
  const figs = useFigures(tourId);
  const summary = useSummary(tourId);
  const [kind, setKind] = useState<Kind>((params.get('kind') as Kind) ?? 'reimbursement');
  const [member, setMember] = useState(params.get('member') ?? '');
  const [from, setFrom] = useState(params.get('from') ?? '');
  const [to, setTo] = useState(params.get('to') ?? '');
  const [amount, setAmount] = useState(params.get('amount') ? String(Number(params.get('amount')) / 100) : '');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [key, setKey] = useState(uuid);
  const [error, setError] = useState<string | null>(null);

  const disb = useAction<Record<string, unknown>>((a) => supabase.rpc('record_disbursement', a), { success: 'Recorded and the group was notified' });
  const settle = useAction<Record<string, unknown>>((a) => supabase.rpc('record_settlement', a), { success: 'Settlement recorded' });
  const fig = (id: string) => figs.data?.find((f) => f.member_id === id);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const paisa = parseTaka(amount);
    if (!paisa) return setError('Enter an amount greater than zero.');
    setError(null);
    try {
      if (kind === 'settlement') {
        if (!from && !to) return setError('Choose who pays and who receives.');
        await settle.mutateAsync({ p_tour: tourId, p_from_member: from || null, p_to_member: to || null, p_amount_paisa: paisa, p_method: method, p_reference: reference || null, p_notes: notes || null, p_idempotency_key: key });
      } else {
        if (!member) return setError('Choose a member.');
        await disb.mutateAsync({ p_tour: tourId, p_member: member, p_kind: kind, p_amount_paisa: paisa, p_method: method, p_reference: reference || null, p_notes: notes || null, p_idempotency_key: key });
      }
      setKey(uuid());
      nav(kind === 'settlement' ? '/settlement' : '/activity');
    } catch { /* toast shown by useAction */ }
  }

  if (!isAdmin) return <Card><p>Only the treasurer or a super admin can pay money out of the fund.</p></Card>;
  if (locked) return <Card><p>Finances are finalised and locked.</p></Card>;
  const f = fig(member);
  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-5">
      <h1 className="text-3xl font-bold">Pay out or settle</h1>
      <Segmented label="Type" value={kind} onChange={setKind} options={[{ value: 'reimbursement', label: 'Reimburse' }, { value: 'refund', label: 'Refund' }, { value: 'settlement', label: 'Settlement' }]} />
      <p className="text-sm muted">
        {kind === 'reimbursement' ? 'Pay a member back from the fund for expenses they paid personally. Capped at what they are still owed for those expenses.'
          : kind === 'refund' ? 'Return surplus money from the fund to a member. Capped at their positive balance.'
            : 'Record money that changed hands to settle balances. Choose "Group fund" when the fund pays or receives.'}
      </p>
      <Card className="space-y-4">
        {kind !== 'settlement' ? (
          <Field label="Member" htmlFor="m">
            <Select id="m" value={member} onChange={(e) => setMember(e.target.value)}>
              <option value="">Choose…</option>
              {members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
            </Select>
            {f && <p className="mt-1 text-sm muted">{kind === 'reimbursement' ? <>Still owed for expenses paid: <Money paisa={f.unreimbursed_paisa} className="font-semibold" /></> : <>Balance: <Money paisa={f.balance_paisa} className="font-semibold" /></>}</p>}
          </Field>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Who pays" htmlFor="from">
              <Select id="from" value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Group fund</option>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select>
            </Field>
            <Field label="Who receives" htmlFor="to">
              <Select id="to" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Group fund</option>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select>
            </Field>
          </div>
        )}
        <Field label="Amount" htmlFor="amt" error={error}><MoneyInput id="amt" value={amount} onChange={setAmount} /></Field>
        {summary.data && <p className="text-sm muted">Group fund holds {formatTaka(summary.data.available_fund_paisa)}.</p>}
        <Field label="Method" htmlFor="meth"><Select id="meth" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>{METHODS.map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select></Field>
        <Field label="Reference (optional)" htmlFor="ref"><Input id="ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} /></Field>
        <Field label="Notes (optional)" htmlFor="notes"><Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className="min-h-[64px]" /></Field>
      </Card>
      <Button type="submit" size="lg" className="w-full" loading={disb.isPending || settle.isPending} disabled={!online}>
        {kind === 'settlement' ? 'Record settlement' : kind === 'refund' ? 'Record refund' : 'Record reimbursement'}
      </Button>
    </form>
  );
}
