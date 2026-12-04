import { useMemo, useState } from 'react';
import { FileText, Image as ImageIcon, Receipt, Search, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { useTour } from '@/hooks/useSession';
import { useCategories, useExpenses, useMembers, useReceipts } from '@/hooks/data';
import { Badge, Button, Card, Empty, Field, Input, LoadingList, Money, Select, Sheet } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { signedUrl, uploadFile } from '@/lib/storage';
import { errorMessage } from '@/lib/errors';
import { parseTaka } from '@/lib/money';
import { RECEIPT_KIND_LABEL } from '@/lib/labels';
import { dayKey, fmtDate } from '@/lib/utils';
import type { Receipt as R } from '@/lib/types';

export default function Vault() {
  const { tourId, me, userId } = useTour();
  const receipts = useReceipts(tourId);
  const members = useMembers(tourId);
  const expenses = useExpenses(tourId);
  const cats = useCategories(tourId);
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [member, setMember] = useState('');
  const [kind, setKind] = useState('');
  const [category, setCategory] = useState('');
  const [date, setDate] = useState('');
  const [preview, setPreview] = useState<{ r: R; url: string } | null>(null);
  const [up, setUp] = useState<{ file: File | null; title: string; amount: string; ref: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const expCat = useMemo(() => new Map((expenses.data ?? []).map((e) => [e.id, e.category_id])), [expenses.data]);

  const list = (receipts.data ?? []).filter((r) => {
    const s = q.toLowerCase();
    return (!s || [r.title, r.file_name, r.transaction_ref, r.amount_paisa != null ? String(r.amount_paisa / 100) : ''].some((v) => v?.toLowerCase().includes(s)))
      && (!member || r.member_id === member) && (!kind || r.kind === kind) && (!date || dayKey(r.created_at) === date)
      && (!category || (r.expense_id && expCat.get(r.expense_id) === category));
  });

  async function open(r: R) {
    try { setPreview({ r, url: await signedUrl(r.bucket, r.storage_path, 300) }); } catch (e) { toast.error(errorMessage(e)); }
  }
  async function doUpload() {
    if (!up?.file) return;
    setBusy(true);
    try {
      const f = await uploadFile('receipts', tourId, me.id, up.file, { maxSide: 1800, targetKb: 900 });
      const { error } = await supabase.from('receipts').insert({ tour_id: tourId, kind: 'expense_receipt', bucket: 'receipts', storage_path: f.path, file_name: f.name, mime_type: f.mime,
        size_bytes: f.size, title: up.title || f.name, member_id: me.id, amount_paisa: up.amount ? parseTaka(up.amount) : null, transaction_ref: up.ref || null, uploaded_by: userId });
      if (error) throw error;
      toast.success('Receipt saved');
      setUp(null);
      qc.invalidateQueries({ queryKey: ['receipts', tourId] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  const who = (id: string | null) => members.data?.find((m) => m.id === id)?.display_name;

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between"><h1 className="text-3xl font-bold">Receipts</h1><Button size="sm" icon={<Upload className="h-4 w-4" />} onClick={() => setUp({ file: null, title: '', amount: '', ref: '' })}>Upload</Button></div>
      <Card className="space-y-3 p-3">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 muted" /><Input aria-label="Search receipts" className="pl-9" placeholder="Title, amount or transaction ID" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Select aria-label="Member" value={member} onChange={(e) => setMember(e.target.value)}><option value="">All members</option>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select>
          <Select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option>{Object.entries(RECEIPT_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{cats.data?.filter((c) => !c.parent_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          <Input aria-label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </Card>
      <Card className="p-2 sm:p-3">
        {receipts.isLoading ? <LoadingList /> : !list.length ? <Empty icon={<Receipt />} title={receipts.data?.length ? 'No receipts match' : 'No receipts yet'} body="Payment proofs are visible only to the payer and the treasurer." /> : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {list.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => open(r)} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-[rgb(var(--surface-2))]">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[rgb(var(--surface-2))]">{r.mime_type === 'application/pdf' ? <FileText className="h-5 w-5" /> : <ImageIcon className="h-5 w-5" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.title ?? r.file_name}</span>
                    <span className="block truncate text-xs muted">{RECEIPT_KIND_LABEL[r.kind]} · {who(r.member_id)} · {fmtDate(r.created_at)}{r.transaction_ref ? ` · ${r.transaction_ref}` : ''}</span>
                  </span>
                  {r.amount_paisa != null && <Money paisa={r.amount_paisa} className="text-sm font-semibold" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Sheet open={!!preview} onOpenChange={(o) => !o && setPreview(null)} title={preview?.r.title ?? 'Receipt'} wide
        footer={preview ? <a href={preview.url} target="_blank" rel="noreferrer" className="mb-1 flex h-11 items-center justify-center rounded-xl bg-lagoon font-semibold text-abyss">Open full size</a> : undefined}>
        {preview && (preview.r.mime_type === 'application/pdf'
          ? <iframe title="PDF preview" src={preview.url} className="h-[60vh] w-full rounded-xl border hairline" />
          : <img src={preview.url} alt={preview.r.title ?? ''} className="w-full rounded-xl" />)}
        {preview && <p className="mt-2 text-xs muted"><Badge>{RECEIPT_KIND_LABEL[preview.r.kind]}</Badge> This private link expires in 5 minutes.</p>}
      </Sheet>
      <Sheet open={!!up} onOpenChange={(o) => !o && setUp(null)} title="Upload receipt" footer={<Button className="mb-1 w-full" loading={busy} disabled={!up?.file} onClick={doUpload}>Save receipt</Button>}>
        {up && (
          <div className="space-y-4">
            <Field label="File" htmlFor="rf"><Input id="rf" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="py-2" onChange={(e) => setUp({ ...up, file: e.target.files?.[0] ?? null })} /></Field>
            <Field label="Title" htmlFor="rt"><Input id="rt" value={up.title} onChange={(e) => setUp({ ...up, title: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount (optional)" htmlFor="ra"><Input id="ra" inputMode="decimal" value={up.amount} onChange={(e) => setUp({ ...up, amount: e.target.value })} /></Field>
              <Field label="Transaction ID (optional)" htmlFor="rr"><Input id="rr" value={up.ref} onChange={(e) => setUp({ ...up, ref: e.target.value })} /></Field>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
