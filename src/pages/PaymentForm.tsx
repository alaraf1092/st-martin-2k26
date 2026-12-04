import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Info, Paperclip, X } from 'lucide-react';
import { toast } from 'sonner';
import { useTour } from '@/hooks/useSession';
import { useAction, useMembers } from '@/hooks/data';
import { useOnline } from '@/hooks/useOnline';
import { Button, Card, Field, Input, MoneyInput, Select, Textarea, Toggle } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { parseTaka, formatTaka } from '@/lib/money';
import { METHODS, METHOD_LABEL } from '@/lib/labels';
import { uploadFile } from '@/lib/storage';
import { errorMessage } from '@/lib/errors';
import { fromLocalInput, toLocalInput, uuid } from '@/lib/utils';
import type { Payment, PaymentMethod } from '@/lib/types';

export default function PaymentForm() {
  const { tourId, me, isAdmin, locked, userId } = useTour();
  const nav = useNavigate();
  const online = useOnline();
  const members = useMembers(tourId);
  const [memberId, setMemberId] = useState(me.id);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('bkash');
  const [ref, setRef] = useState('');
  const [paidAt, setPaidAt] = useState(toLocalInput(null));
  const [notes, setNotes] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [confirmNow, setConfirmNow] = useState(isAdmin);
  const [key, setKey] = useState(uuid);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = useAction<Record<string, unknown>, Payment>((args) => supabase.rpc('submit_payment', args), {
    success: (p) => (p.status === 'confirmed' ? `Payment of ${formatTaka(p.amount_paisa)} confirmed` : 'Payment submitted — waiting for the treasurer to verify it'),
  });

  const needsRef = ['bkash', 'nagad', 'rocket', 'bank_transfer'].includes(method);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const paisa = parseTaka(amount);
    const errs: Record<string, string> = {};
    if (!paisa || paisa <= 0) errs.amount = 'Enter an amount greater than zero (up to two decimals).';
    if (needsRef && !ref.trim()) errs.ref = `Enter the ${METHOD_LABEL[method]} transaction ID so the treasurer can match it.`;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    try {
      let proofPath: string | null = null;
      let uploaded: Awaited<ReturnType<typeof uploadFile>> | null = null;
      if (proof) {
        setUploading(true);
        uploaded = await uploadFile('payment-proofs', tourId, memberId === me.id ? me.id : me.id, proof, { maxSide: 1600, targetKb: 700 });
        // Proofs live in the payer's folder; admins recording for others attach from their own folder via the receipts vault instead.
        proofPath = memberId === me.id ? uploaded.path : null;
        setUploading(false);
      }
      const p = await submit.mutateAsync({
        p_tour: tourId, p_member: memberId, p_amount_paisa: paisa, p_method: method, p_paid_at: fromLocalInput(paidAt),
        p_transaction_ref: ref.trim() || null, p_proof_path: proofPath, p_notes: notes.trim() || null, p_idempotency_key: key, p_confirm: isAdmin && confirmNow,
      });
      if (uploaded) {
        await supabase.from('receipts').insert({
          tour_id: tourId, kind: 'payment_proof', bucket: 'payment-proofs', storage_path: uploaded.path, file_name: uploaded.name, mime_type: uploaded.mime,
          size_bytes: uploaded.size, title: `Payment proof · ${formatTaka(p.amount_paisa)}`, member_id: me.id, payment_id: memberId === me.id ? p.id : null,
          amount_paisa: p.amount_paisa, transaction_ref: p.transaction_ref, uploaded_by: userId,
        });
      }
      setKey(uuid());
      nav(memberId === me.id ? '/me' : '/approvals');
    } catch (err) {
      setUploading(false);
      if (!submit.isError) toast.error(errorMessage(err));
    }
  }

  if (locked) return <Card><p>Finances are finalised. No new payments can be recorded.</p></Card>;

  return (
    <form onSubmit={onSubmit} className="mx-auto max-w-xl space-y-5">
      <h1 className="text-3xl font-bold">{isAdmin ? 'Record a payment' : 'Submit my payment'}</h1>
      <Card className="space-y-4">
        {isAdmin && (
          <Field label="Member" htmlFor="member">
            <Select id="member" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
              {members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}{m.id === me.id ? ' (me)' : ''}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Amount" htmlFor="amount" error={errors.amount} hint="Part payments are fine — pay in as many instalments as you like.">
          <MoneyInput id="amount" value={amount} onChange={setAmount} autoFocus />
        </Field>
        <Field label="Method" htmlFor="method">
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment method">
            {METHODS.map((m) => (
              <button type="button" key={m} role="radio" aria-checked={method === m} onClick={() => setMethod(m)}
                className={`h-11 rounded-xl border text-sm font-semibold transition-colors ${method === m ? 'border-lagoon bg-lagoon/15' : 'hairline hover:bg-[rgb(var(--surface-2))]'}`}>
                {METHOD_LABEL[m]}
              </button>
            ))}
          </div>
        </Field>
        <Field label={needsRef ? 'Transaction ID' : 'Reference (optional)'} htmlFor="ref" error={errors.ref}>
          <Input id="ref" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={80} autoComplete="off" placeholder={method === 'bkash' ? 'e.g. 9JK2X1ABCD' : ''} />
        </Field>
        <Field label="Paid on" htmlFor="paidAt" hint="Bangladesh time">
          <Input id="paidAt" type="datetime-local" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} max={toLocalInput(null)} />
        </Field>
        <Field label="Proof (optional)" htmlFor="proof" hint="Screenshot or PDF. Only you and the treasurer can see it.">
          {proof ? (
            <div className="flex items-center gap-2 rounded-xl bg-[rgb(var(--surface-2))] px-3 py-2.5 text-sm">
              <Paperclip className="h-4 w-4" aria-hidden /><span className="flex-1 truncate">{proof.name}</span>
              <button type="button" aria-label="Remove file" onClick={() => setProof(null)}><X className="h-4 w-4" /></button>
            </div>
          ) : (
            <Input id="proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setProof(e.target.files?.[0] ?? null)} className="py-2" />
          )}
          {isAdmin && memberId !== me.id && proof && <p className="mt-1 text-xs muted">Recording for someone else: the file is stored in your folder and listed in Receipts.</p>}
        </Field>
        <Field label="Notes (optional)" htmlFor="notes">
          <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className="min-h-[64px]" />
        </Field>
        {isAdmin && <Toggle checked={confirmNow} onChange={setConfirmNow} label="I received this money" description="Confirms it immediately and updates the group fund." />}
      </Card>
      <p className="flex gap-2 text-sm muted"><Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />bKash, Nagad and Rocket transfers are not detected automatically. The treasurer checks the transaction ID and confirms it.</p>
      <Button type="submit" size="lg" className="w-full" loading={submit.isPending || uploading} disabled={!online}>
        {!online ? 'Offline — reconnect to submit' : isAdmin && confirmNow ? 'Record and confirm' : 'Submit payment'}
      </Button>
    </form>
  );
}
