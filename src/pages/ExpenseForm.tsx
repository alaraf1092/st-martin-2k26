import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, Check, Paperclip, X } from 'lucide-react';
import { toast } from 'sonner';
import { useTour } from '@/hooks/useSession';
import { useAction, useBookings, useCategories, useExpenses, useMembers, useSummary } from '@/hooks/data';
import { useOnline } from '@/hooks/useOnline';
import { Avatar, Button, Card, ConfirmDialog, Field, Input, Money, MoneyInput, Segmented, Select, Textarea, Toggle } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { formatTaka, parsePercentToBp, parseTaka } from '@/lib/money';
import { computeAllocations, evenBasisPoints, SplitError, type SplitMethod } from '@/lib/split';
import { SPLIT_LABEL } from '@/lib/labels';
import { uploadFile } from '@/lib/storage';
import { errorMessage } from '@/lib/errors';
import { fromLocalInput, toLocalInput, uuid } from '@/lib/utils';
import type { Expense, PaymentSource } from '@/lib/types';

export default function ExpenseForm() {
  const { tourId, me, isAdmin, locked, userId, settings } = useTour();
  const nav = useNavigate();
  const online = useOnline();
  const [params] = useSearchParams();
  const correctId = params.get('correct');
  const members = useMembers(tourId);
  const cats = useCategories(tourId);
  const bookings = useBookings(tourId);
  const expenses = useExpenses(tourId);
  const summary = useSummary(tourId);
  const original = correctId ? expenses.data?.find((e) => e.id === correctId) : undefined;

  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subId, setSubId] = useState('');
  const [spentAt, setSpentAt] = useState(toLocalInput(null));
  const [source, setSource] = useState<PaymentSource>(isAdmin ? 'group_fund' : 'member');
  const [paidBy, setPaidBy] = useState(me.id);
  const [method, setMethod] = useState<SplitMethod>('equal_all');
  const [selected, setSelected] = useState<string[]>([]);
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [percent, setPercent] = useState<Record<string, string>>({});
  const [vendor, setVendor] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [txRef, setTxRef] = useState('');
  const [bookingId, setBookingId] = useState('');
  const [planned, setPlanned] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [isAdvance, setIsAdvance] = useState(false);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [key, setKey] = useState(uuid);
  const [busy, setBusy] = useState(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const active = useMemo(() => (members.data ?? []).filter((m) => m.participation_status !== 'withdrawn'), [members.data]);
  useEffect(() => { if (!selected.length && active.length) setSelected(active.map((m) => m.id)); }, [active, selected.length]);
  const topCats = (cats.data ?? []).filter((c) => !c.parent_id && c.is_active);
  const subCats = (cats.data ?? []).filter((c) => c.parent_id === categoryId && c.is_active);
  useEffect(() => { if (!categoryId && topCats.length) setCategoryId(topCats[0].id); }, [topCats, categoryId]);

  // Prefill when correcting an approved expense.
  useEffect(() => {
    if (!original) return;
    setTitle(original.title); setAmount(String(original.amount_paisa / 100)); setCategoryId(original.category_id); setSubId(original.subcategory_id ?? '');
    setSpentAt(toLocalInput(original.spent_at)); setSource(original.payment_source); setPaidBy(original.paid_by_member_id ?? me.id);
    setMethod(original.split_method); setVendor(original.vendor ?? ''); setLocation(original.location ?? ''); setDescription(original.description ?? '');
    setTxRef(original.transaction_ref ?? '');
    if (original.split_spec.participants?.length) setSelected(original.split_spec.participants);
    if (original.split_spec.custom?.length) setCustom(Object.fromEntries(original.split_spec.custom.map((c) => [c.member_id, String(c.amount_paisa / 100)])));
    if (original.split_spec.percent?.length) setPercent(Object.fromEntries(original.split_spec.percent.map((c) => [c.member_id, String(c.basis_points / 100)])));
  }, [original, me.id]);

  const paisa = parseTaka(amount);
  const personalFor = method === 'personal' ? (selected.length === 1 ? selected[0] : source === 'member' ? paidBy : selected[0]) : null;
  const preview = useMemo(() => {
    if (!paisa || !members.data) return { rows: [] as { memberId: string; share: number }[], error: null as string | null };
    try {
      const rows = computeAllocations({
        amount: paisa, method, members: members.data.map((m) => ({ id: m.id, sortOrder: m.sort_order, withdrawn: m.participation_status === 'withdrawn' })),
        paidBy: source === 'member' ? paidBy : null,
        participants: method === 'equal_selected' ? selected : method === 'personal' && personalFor ? [personalFor] : undefined,
        custom: Object.entries(custom).map(([memberId, v]) => ({ memberId, amount: parseTaka(v || '0') ?? -1 })),
        percent: Object.entries(percent).map(([memberId, v]) => ({ memberId, basisPoints: parsePercentToBp(v || '0') ?? -1 })),
      });
      return { rows, error: null };
    } catch (e) {
      return { rows: [], error: e instanceof SplitError ? e.message.replace(/(\d+) but the expense is (\d+)/, (_m, a, b) => `${formatTaka(+a)} but the expense is ${formatTaka(+b)}`) : 'Invalid split' };
    }
  }, [paisa, method, members.data, selected, custom, percent, source, paidBy, personalFor]);

  const create = useAction<Record<string, unknown>, Expense>((a) => supabase.rpc('create_expense', a), {
    success: (e) => (e.status === 'approved' ? `${e.title} recorded` : e.status === 'planned' ? `${e.title} added as planned` : 'Claim sent to the treasurer for approval'),
  });
  const correct = useAction<Record<string, unknown>, Expense>((a) => supabase.rpc('correct_expense', a), { success: 'Expense corrected' });

  function payload(receiptPath: string | null) {
    return {
      title: title.trim(), amount_paisa: paisa, category_id: categoryId, subcategory_id: subId || null, spent_at: fromLocalInput(spentAt),
      payment_source: source, paid_by_member_id: source === 'member' ? paidBy : null, split_method: method,
      participants: method === 'equal_selected' ? selected : method === 'personal' && personalFor ? [personalFor] : [],
      custom: method === 'custom_amount' ? Object.entries(custom).map(([member_id, v]) => ({ member_id, amount_paisa: parseTaka(v || '0') ?? 0 })) : [],
      percent: method === 'percentage' ? Object.entries(percent).map(([member_id, v]) => ({ member_id, basis_points: parsePercentToBp(v || '0') ?? 0 })) : [],
      vendor: vendor.trim() || null, location: location.trim() || null, description: description.trim() || null, transaction_ref: txRef.trim() || null,
      receipt_path: receiptPath, booking_id: bookingId || null, is_advance: isAdvance, mode: planned ? 'planned' : 'record', is_committed: committed,
    };
  }

  function validate() {
    const errs: Record<string, string> = {};
    if (!title.trim()) errs.title = 'Give the expense a short title.';
    if (!paisa) errs.amount = 'Enter an amount greater than zero.';
    if (preview.error) errs.split = preview.error;
    if (!planned && source === 'group_fund' && paisa && summary.data && paisa > summary.data.available_fund_paisa)
      errs.amount = `The group fund only has ${formatTaka(summary.data.available_fund_paisa)}. Record it as paid by a member instead.`;
    setErrors(errs);
    return !Object.keys(errs).length;
  }

  async function save(reason?: string) {
    setBusy(true);
    try {
      let up: Awaited<ReturnType<typeof uploadFile>> | null = null;
      if (receipt) up = await uploadFile('receipts', tourId, me.id, receipt, { maxSide: 1800, targetKb: 900 });
      const e = correctId
        ? await correct.mutateAsync({ p_expense: correctId, p_payload: payload(up?.path ?? original?.receipt_path ?? null), p_reason: reason, p_idempotency_key: key })
        : await create.mutateAsync({ p_tour: tourId, p_payload: payload(up?.path ?? null), p_idempotency_key: key });
      if (up) {
        await supabase.from('receipts').insert({ tour_id: tourId, kind: 'expense_receipt', bucket: 'receipts', storage_path: up.path, file_name: up.name, mime_type: up.mime,
          size_bytes: up.size, title: e.title, member_id: me.id, expense_id: e.id, amount_paisa: e.amount_paisa, transaction_ref: e.transaction_ref, uploaded_by: userId });
      }
      setKey(uuid());
      nav('/activity');
    } catch (err) {
      if (!(create.isError || correct.isError)) toast.error(errorMessage(err));
    } finally { setBusy(false); setReasonOpen(false); }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    if (correctId) setReasonOpen(true); else save();
  }

  if (locked) return <Card><p>Finances are finalised. No new expenses can be recorded.</p></Card>;
  if (!isAdmin && !settings.allow_member_expense_claims) return <Card><p>Expense claims by members are switched off for this tour.</p></Card>;
  const nameOf = (id: string) => members.data?.find((m) => m.id === id);
  const shareOf = new Map(preview.rows.map((r) => [r.memberId, r.share]));
  const recentTitles = [...new Set((expenses.data ?? []).filter((x) => x.category_id === categoryId).map((x) => x.title))].slice(0, 5);

  return (
    <form onSubmit={onSubmit} className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-3xl font-bold">{correctId ? 'Correct expense' : isAdmin ? 'Add an expense' : 'Claim an expense'}</h1>
      {correctId && <p className="rounded-xl bg-sun/15 p-3 text-sm">The original stays in the history and is reversed; this corrected version replaces it.</p>}

      <Card className="space-y-4">
        <Field label="What was it?" htmlFor="title" error={errors.title}>
          <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Seafood dinner at the beach" />
          {!title && recentTitles.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">{recentTitles.map((t) => <button type="button" key={t} onClick={() => setTitle(t)} className="rounded-full bg-[rgb(var(--surface-2))] px-3 py-1 text-xs font-medium">{t}</button>)}</div>
          )}
        </Field>
        <Field label="Amount" htmlFor="amount" error={errors.amount}><MoneyInput id="amount" value={amount} onChange={setAmount} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" htmlFor="cat">
            <Select id="cat" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setSubId(''); }}>
              {topCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Subcategory" htmlFor="sub">
            <Select id="sub" value={subId} onChange={(e) => setSubId(e.target.value)}>
              <option value="">—</option>
              {subCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="When" htmlFor="when" hint="Bangladesh time"><Input id="when" type="datetime-local" value={spentAt} onChange={(e) => setSpentAt(e.target.value)} /></Field>
      </Card>

      <Card className="space-y-4">
        <h2 className="font-semibold">Who paid</h2>
        {isAdmin ? (
          <Segmented label="Payment source" value={source} onChange={setSource} options={[{ value: 'group_fund', label: 'Group fund' }, { value: 'member', label: 'A member, personally' }]} />
        ) : <p className="text-sm muted">You paid this yourself. Once approved, the group owes you for everyone else's share.</p>}
        {source === 'group_fund' && summary.data && <p className="text-sm muted">Group fund has <Money paisa={summary.data.available_fund_paisa} className="font-semibold text-[rgb(var(--text))]" /> available.</p>}
        {source === 'member' && isAdmin && (
          <Field label="Paid by" htmlFor="paidBy">
            <Select id="paidBy" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select>
          </Field>
        )}
      </Card>

      <Card className="space-y-4">
        <h2 className="font-semibold">Split</h2>
        <Select aria-label="Split method" value={method} onChange={(e) => setMethod(e.target.value as SplitMethod)}>
          {(Object.keys(SPLIT_LABEL) as SplitMethod[]).map((m) => <option key={m} value={m}>{SPLIT_LABEL[m]}</option>)}
        </Select>
        {method === 'percentage' && (
          <Button type="button" variant="quiet" size="sm" onClick={() => setPercent(Object.fromEntries(evenBasisPoints(active.map((m) => m.id)).map((p) => [p.memberId, (p.basisPoints / 100).toFixed(2)])))}>Fill evenly</Button>
        )}
        <ul className="divide-y hairline">
          {(method === 'equal_all' ? active : members.data ?? []).map((m) => {
            const on = method === 'equal_selected' ? selected.includes(m.id) : method === 'personal' ? personalFor === m.id : true;
            const share = shareOf.get(m.id);
            return (
              <li key={m.id} className="flex items-center gap-3 py-2">
                {(method === 'equal_selected' || method === 'personal') ? (
                  <button type="button" role={method === 'personal' ? 'radio' : 'checkbox'} aria-checked={on} aria-label={m.display_name}
                    onClick={() => setSelected((s) => (method === 'personal' ? [m.id] : s.includes(m.id) ? s.filter((x) => x !== m.id) : [...s, m.id]))}
                    className={`grid h-6 w-6 place-items-center rounded-md border ${on ? 'border-lagoon bg-lagoon text-abyss' : 'hairline'}`}>{on && <Check className="h-4 w-4" />}</button>
                ) : null}
                <Avatar name={m.display_name} initials={m.initials} color={m.avatar_color} path={m.avatar_path} size={30} />
                <span className="flex-1 font-medium">{m.display_name}</span>
                {method === 'custom_amount' ? (
                  <Input aria-label={`${m.display_name} amount`} inputMode="decimal" className="h-9 w-28 text-right" placeholder="0" value={custom[m.id] ?? ''} onChange={(e) => setCustom({ ...custom, [m.id]: e.target.value })} />
                ) : method === 'percentage' ? (
                  <div className="flex items-center gap-1"><Input aria-label={`${m.display_name} percent`} inputMode="decimal" className="h-9 w-20 text-right" placeholder="0" value={percent[m.id] ?? ''} onChange={(e) => setPercent({ ...percent, [m.id]: e.target.value })} /><span className="muted">%</span></div>
                ) : null}
                <span className="w-20 text-right text-sm">{share !== undefined ? <Money paisa={share} className="font-semibold" /> : <span className="muted">—</span>}</span>
              </li>
            );
          })}
        </ul>
        {errors.split || preview.error ? (
          <p className="flex items-center gap-2 text-sm neg" role="alert"><AlertCircle className="h-4 w-4" />{errors.split || preview.error}</p>
        ) : paisa ? (
          <p className="text-sm muted">Shares add up exactly to <Money paisa={paisa} className="font-semibold text-[rgb(var(--text))]" />. Any leftover paisa from rounding go to the first members in the list.</p>
        ) : null}
        {source === 'member' && paisa && !preview.error && (
          <p className="rounded-xl bg-lagoon/10 p-3 text-sm">
            {nameOf(paidBy)?.display_name} paid <Money paisa={paisa} />{shareOf.has(paidBy) ? <> and their own share is <Money paisa={shareOf.get(paidBy)!} /></> : null}, so the group will owe them <Money paisa={paisa - (shareOf.get(paidBy) ?? 0)} className="font-semibold" />.
          </p>
        )}
      </Card>

      <Card className="space-y-4">
        <h2 className="font-semibold">Details <span className="font-normal muted">(optional)</span></h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Vendor or business" htmlFor="vendor"><Input id="vendor" value={vendor} onChange={(e) => setVendor(e.target.value)} maxLength={120} /></Field>
          <Field label="Location" htmlFor="loc"><Input id="loc" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={160} /></Field>
          <Field label="Transaction reference" htmlFor="tx"><Input id="tx" value={txRef} onChange={(e) => setTxRef(e.target.value)} maxLength={80} /></Field>
          {isAdmin && (bookings.data?.length ?? 0) > 0 && (
            <Field label="Booking" htmlFor="booking">
              <Select id="booking" value={bookingId} onChange={(e) => setBookingId(e.target.value)}><option value="">—</option>{bookings.data!.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</Select>
            </Field>
          )}
        </div>
        <Field label="Description" htmlFor="desc"><Textarea id="desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} className="min-h-[64px]" /></Field>
        <Field label="Receipt" htmlFor="receipt" hint="Photo or PDF, compressed before upload.">
          {receipt ? (
            <div className="flex items-center gap-2 rounded-xl bg-[rgb(var(--surface-2))] px-3 py-2.5 text-sm"><Paperclip className="h-4 w-4" /><span className="flex-1 truncate">{receipt.name}</span><button type="button" aria-label="Remove file" onClick={() => setReceipt(null)}><X className="h-4 w-4" /></button></div>
          ) : <Input id="receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="py-2" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} />}
        </Field>
        {isAdmin && !correctId && (
          <div className="divide-y hairline">
            <Toggle checked={planned} onChange={setPlanned} label="Not paid yet (planned)" description="Shows in upcoming costs without touching the cash balance." />
            {planned && <Toggle checked={committed} onChange={setCommitted} label="Committed / reserved" description="A booking or reservation we must still pay." />}
            <Toggle checked={isAdvance} onChange={setIsAdvance} label="This is an advance payment" />
          </div>
        )}
      </Card>

      <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!online}>
        {!online ? 'Offline — reconnect to save' : correctId ? 'Save correction' : planned ? 'Add planned expense' : isAdmin ? 'Record expense' : 'Send claim for approval'}
      </Button>
      <ConfirmDialog open={reasonOpen} onOpenChange={setReasonOpen} title="Why is this being corrected?" confirmLabel="Save correction" requireReason loading={busy} onConfirm={(r) => save(r)}
        body="The original expense is reversed and kept in the history. Everyone is notified of the change." />
    </form>
  );
}
