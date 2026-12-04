import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Camera, FileDown, FileText, Image as ImageIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { useTour } from '@/hooks/useSession';
import { useAllocations, useExpenses, useFigures, useLedger, useMembers, usePaymentFeed, usePayments, useReceipts } from '@/hooks/data';
import { Avatar, Button, Card, Empty, ErrorBox, Money, Row, SectionTitle, Skeleton, StatusBadge } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { uploadFile, signedUrl } from '@/lib/storage';
import { errorMessage } from '@/lib/errors';
import { ENTRY_LABEL, METHOD_LABEL } from '@/lib/labels';
import { fmtDate, fmtDateTime } from '@/lib/utils';
import type { Payment } from '@/lib/types';
import { loadReportData, memberStatementPdf } from '@/lib/exports';
import { useI18n } from '@/lib/i18n';

export default function MemberDetail({ self }: { self?: boolean }) {
  const params = useParams();
  const { tourId, me, isAdmin, locked } = useTour();
  const { t } = useI18n();
  const qc = useQueryClient();
  const memberId = self ? me.id : params.id!;
  const isMe = memberId === me.id;
  const figs = useFigures(tourId);
  const members = useMembers(tourId);
  const ledger = useLedger(tourId);
  const expenses = useExpenses(tourId);
  const allocs = useAllocations(tourId);
  const payments = usePayments(tourId); // own rows or all (admins)
  const feed = usePaymentFeed(tourId);
  const receipts = useReceipts(tourId);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const f = figs.data?.find((x) => x.member_id === memberId);
  const member = members.data?.find((m) => m.id === memberId);
  const canSeePrivate = isMe || isAdmin;
  const history = useMemo(() => (canSeePrivate ? payments.data?.filter((p) => p.member_id === memberId) : feed.data?.filter((p) => p.member_id === memberId)) ?? [], [canSeePrivate, payments.data, feed.data, memberId]);
  const shares = useMemo(() => {
    const byExp = new Map((expenses.data ?? []).map((e) => [e.id, e]));
    return (allocs.data ?? []).filter((a) => a.member_id === memberId && byExp.get(a.expense_id)?.status === 'approved')
      .map((a) => ({ ...a, e: byExp.get(a.expense_id)! })).sort((a, b) => b.e.spent_at.localeCompare(a.e.spent_at));
  }, [allocs.data, expenses.data, memberId]);
  const myLedger = (ledger.data ?? []).filter((l) => l.account === 'member' && l.member_id === memberId).slice(0, 12);
  const myReceipts = (receipts.data ?? []).filter((r) => r.member_id === memberId);

  async function onAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const up = await uploadFile('avatars', tourId, me.id, file, { maxSide: 512, targetKb: 180 });
      const { error } = await supabase.rpc('update_my_member', { p_tour: tourId, p_avatar_path: up.path });
      if (error) throw error;
      await qc.invalidateQueries({ predicate: (q) => ['members', 'figures', 'tour'].includes(String(q.queryKey[0])) });
      toast.success('Profile photo updated');
    } catch (err) { toast.error(errorMessage(err)); } finally { setUploading(false); e.target.value = ''; }
  }
  async function statement() {
    setExporting(true);
    try { memberStatementPdf(await loadReportData(tourId, isAdmin), memberId); } catch (err) { toast.error(errorMessage(err)); } finally { setExporting(false); }
  }
  async function openReceipt(bucket: any, path: string) {
    try { window.open(await signedUrl(bucket, path), '_blank', 'noopener'); } catch (err) { toast.error(errorMessage(err)); }
  }

  if (figs.error) return <ErrorBox error={figs.error} onRetry={() => figs.refetch()} />;
  if (!f || !member) return <div className="space-y-4"><Skeleton className="h-24 rounded-2xl" /><Skeleton className="h-52 rounded-2xl" /></div>;
  const owe = Math.max(-f.balance_paisa, 0);
  const refund = Math.max(f.balance_paisa, 0);
  const stats: [string, number, string?][] = [
    ['Total payments', f.contributed_paisa, 'pos'], ['Outstanding contribution', f.outstanding_paisa, f.outstanding_paisa ? 'neg' : undefined],
    ['Pending payments', f.pending_paisa], ['Allocated tour expenses', f.share_paisa],
    ['Paid personally for the group', f.fronted_paisa], ['Owed to me (not yet reimbursed)', f.unreimbursed_paisa],
    ['Money I owe', owe, owe ? 'neg' : undefined], ['Estimated refund', refund, refund ? 'pos' : undefined],
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <div className="relative">
          <Avatar name={member.display_name} initials={member.initials} color={member.avatar_color} path={member.avatar_path} size={72} />
          {isMe && (
            <>
              <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} aria-label="Change profile photo"
                className="absolute -bottom-1 -right-1 grid h-8 w-8 place-items-center rounded-full bg-lagoon text-abyss shadow"><Camera className="h-4 w-4" /></button>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onAvatar} />
            </>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-3xl font-bold">{isMe ? t('My dashboard') : member.display_name}</h1>
          <p className="muted">{isMe ? member.display_name : `${member.participation_status === 'confirmed' ? 'Going' : member.participation_status}`} · target <Money paisa={f.target_paisa} /></p>
        </div>
        <Button variant="secondary" size="sm" onClick={statement} loading={exporting} icon={<FileDown className="h-4 w-4" />}>Statement</Button>
      </div>

      <section className={`rounded-2xl p-5 ${f.balance_paisa > 0 ? 'bg-seagrass/15' : f.balance_paisa < 0 ? 'bg-coral/12' : 'bg-lagoon/12'}`}>
        <p className="text-sm muted">{isMe ? t('My balance') : 'Balance'}</p>
        <p className="font-display text-4xl font-bold"><Money paisa={Math.abs(f.balance_paisa)} /></p>
        <p className="mt-1 text-sm">{f.balance_paisa > 0 ? (isMe ? 'The group owes you this. It comes back to you as a reimbursement, refund or settlement.' : 'The group owes this member.') : f.balance_paisa < 0 ? (isMe ? 'You owe this to the group. Pay your contribution or settle at the end of the tour.' : 'This member owes the group.') : 'Nothing owed either way.'}</p>
        {isMe && f.outstanding_paisa > 0 && !locked && <Link to="/add/payment" className="mt-3 inline-block rounded-xl bg-lagoon px-4 py-2 text-sm font-semibold text-abyss">Pay my contribution</Link>}
      </section>

      <Card>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {stats.map(([l, v, tone]) => (
            <div key={l}><dt className="text-xs muted">{l}</dt><dd className={`font-display text-lg font-semibold ${tone ?? ''}`}><Money paisa={v} /></dd></div>
          ))}
        </dl>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle>{t('Payment history')}</SectionTitle>
          {history.length ? (
            <div className="divide-y hairline">
              {history.map((p) => { const full = p as Partial<Payment>; return (
                <Row key={p.id} title={<Money paisa={p.amount_paisa} className="font-semibold" />} subtitle={`${METHOD_LABEL[p.method]} · ${fmtDateTime(p.paid_at)}${full.transaction_ref ? ` · ${full.transaction_ref}` : ''}`}
                  right={<div className="flex flex-col items-end gap-1"><StatusBadge status={p.status} />{full.proof_path && <button type="button" className="text-xs font-semibold text-[rgb(var(--accent))]" onClick={() => openReceipt('payment-proofs', full.proof_path!)}>View proof</button>}</div>} />
              ); })}
            </div>
          ) : <Empty title="No payments yet" body={isMe ? 'Submit a payment with its transaction ID and it will appear here once the treasurer confirms it.' : undefined} />}
        </Card>
        <Card>
          <SectionTitle>Share of expenses</SectionTitle>
          {shares.length ? (
            <div className="divide-y hairline">
              {shares.slice(0, 15).map((a) => (
                <Row key={a.expense_id} title={a.e.title} subtitle={`${fmtDate(a.e.spent_at)} · total ${new Intl.NumberFormat('en-IN').format(a.e.amount_paisa / 100)}`} right={<Money paisa={a.share_paisa} className="font-semibold" />} />
              ))}
            </div>
          ) : <Empty title="No shared expenses yet" />}
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle>{t('Recent activity')}</SectionTitle>
          {myLedger.length ? (
            <div className="divide-y hairline">
              {myLedger.map((l) => (
                <Row key={l.id} title={`${ENTRY_LABEL[l.entry_type]}${l.is_reversal ? ' (reversed)' : ''}`} subtitle={`${l.memo ?? ''} · ${fmtDate(l.created_at)}`}
                  right={<Money paisa={l.amount_paisa} sign className={l.amount_paisa > 0 ? 'pos font-semibold' : 'font-semibold'} />} />
              ))}
            </div>
          ) : <Empty title="No ledger entries yet" />}
        </Card>
        <Card>
          <SectionTitle>Receipts</SectionTitle>
          {myReceipts.length ? (
            <div className="divide-y hairline">
              {myReceipts.map((r) => (
                <Row key={r.id} onClick={() => openReceipt(r.bucket, r.storage_path)} left={r.mime_type === 'application/pdf' ? <FileText className="h-5 w-5 muted" /> : <ImageIcon className="h-5 w-5 muted" />}
                  title={r.title ?? r.file_name} subtitle={fmtDate(r.created_at)} />
              ))}
            </div>
          ) : <Empty title="No receipts" body={canSeePrivate ? undefined : 'Payment proofs are private to each member and the treasurer.'} />}
        </Card>
      </div>
    </div>
  );
}
