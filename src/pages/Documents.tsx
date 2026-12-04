import { useState } from 'react';
import { FileText, FolderLock, LifeBuoy, Plus, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { useTour } from '@/hooks/useSession';
import { useAction, useBookings, useMembers, useReceipts } from '@/hooks/data';
import { Badge, Button, Card, Empty, Field, Input, LoadingList, Money, MoneyInput, Row, SectionTitle, Select, Sheet, StatusBadge, Textarea } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { signedUrl, uploadFile } from '@/lib/storage';
import { errorMessage } from '@/lib/errors';
import { paisaToDecimalString, parseTaka } from '@/lib/money';
import { RECEIPT_KIND_LABEL } from '@/lib/labels';
import { fmtDate, fromLocalInput, toLocalInput } from '@/lib/utils';
import type { Booking } from '@/lib/types';

export default function Documents() {
  const { tourId, me, isAdmin, settings, userId } = useTour();
  const bookings = useBookings(tourId);
  const receipts = useReceipts(tourId);
  const members = useMembers(tourId);
  const qc = useQueryClient();
  const [edit, setEdit] = useState<(Partial<Booking> & { total?: string; advance?: string }) | null>(null);
  const [upload, setUpload] = useState<{ file: File | null; title: string; kind: string; booking: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const docs = (receipts.data ?? []).filter((r) => r.bucket === 'documents');

  const save = useAction<NonNullable<typeof edit>>((b) => {
    const row = { tour_id: tourId, kind: b.kind, title: b.title, provider: b.provider || null, booking_ref: b.booking_ref || null, status: b.status, payment_status: b.payment_status,
      total_paisa: b.total ? parseTaka(b.total) : null, advance_paisa: b.advance ? parseTaka(b.advance) : null, starts_at: b.starts_at || null, ends_at: b.ends_at || null,
      responsible_member_id: b.responsible_member_id || null, notes: b.notes || null, created_by: userId };
    return b.id ? supabase.from('bookings').update(row).eq('id', b.id) : supabase.from('bookings').insert(row);
  }, { success: 'Booking saved', invalidate: ['bookings'], notify: false });

  async function doUpload() {
    if (!upload?.file) return;
    setBusy(true);
    try {
      const up = await uploadFile('documents', tourId, me.id, upload.file, { maxSide: 2000, targetKb: 1200 });
      const { error } = await supabase.from('receipts').insert({ tour_id: tourId, kind: upload.kind, bucket: 'documents', storage_path: up.path, file_name: up.name, mime_type: up.mime,
        size_bytes: up.size, title: upload.title || up.name, member_id: me.id, booking_id: upload.booking || null, uploaded_by: userId });
      if (error) throw error;
      toast.success('Document uploaded');
      setUpload(null);
      qc.invalidateQueries({ queryKey: ['receipts', tourId] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  const open = async (path: string) => { try { window.open(await signedUrl('documents', path), '_blank', 'noopener'); } catch (e) { toast.error(errorMessage(e)); } };
  const person = (id: string | null) => members.data?.find((m) => m.id === id)?.display_name;

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold">Bookings & documents</h1>
      {settings.emergency_info && (
        <Card className="border-coral/40">
          <SectionTitle><span className="flex items-center gap-2"><LifeBuoy className="h-5 w-5 neg" />Emergency information</span></SectionTitle>
          <p className="whitespace-pre-line text-[15px]">{settings.emergency_info}</p>
        </Card>
      )}
      <Card>
        <SectionTitle action={isAdmin && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEdit({ kind: 'hotel', status: 'planned', payment_status: 'unpaid' })}>Booking</Button>}>Bookings</SectionTitle>
        {bookings.isLoading ? <LoadingList rows={3} /> : !bookings.data?.length ? <Empty icon={<FolderLock />} title="No bookings recorded" body="Bus, ship and hotel bookings appear here with their reference and who is responsible." /> : (
          <div className="divide-y hairline">
            {bookings.data.map((b) => (
              <Row key={b.id} onClick={isAdmin ? () => setEdit({ ...b, total: b.total_paisa != null ? paisaToDecimalString(b.total_paisa) : '', advance: b.advance_paisa != null ? paisaToDecimalString(b.advance_paisa) : '' }) : undefined}
                title={<>{b.title} <Badge className="ml-1">{b.kind}</Badge></>}
                subtitle={[b.provider, b.booking_ref && `Ref ${b.booking_ref}`, b.starts_at && fmtDate(b.starts_at), person(b.responsible_member_id) && `by ${person(b.responsible_member_id)}`].filter(Boolean).join(' · ')}
                right={<div className="space-y-1"><StatusBadge status={b.status} /><div><StatusBadge status={b.payment_status} /></div>{b.total_paisa != null && <Money paisa={b.total_paisa} className="block text-sm font-semibold" />}</div>} />
            ))}
          </div>
        )}
      </Card>
      <Card>
        <SectionTitle action={isAdmin && <Button size="sm" variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => setUpload({ file: null, title: '', kind: 'ticket', booking: '' })}>Upload</Button>}>Documents</SectionTitle>
        {!docs.length ? <Empty title="No documents yet" body="Tickets and booking confirmations are stored privately. No ID documents are needed here." /> : (
          <div className="divide-y hairline">
            {docs.map((d) => <Row key={d.id} onClick={() => open(d.storage_path)} left={<FileText className="h-5 w-5 muted" />} title={d.title ?? d.file_name} subtitle={`${RECEIPT_KIND_LABEL[d.kind]} · ${fmtDate(d.created_at)}`} />)}
          </div>
        )}
      </Card>

      <Sheet open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? 'Edit booking' : 'New booking'}
        footer={<Button className="mb-1 w-full" loading={save.isPending} disabled={!edit?.title} onClick={async () => { try { await save.mutateAsync(edit!); setEdit(null); } catch { /* toast */ } }}>Save booking</Button>}>
        {edit && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type" htmlFor="bk"><Select id="bk" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Booking['kind'] })}>{['bus', 'train', 'ship', 'hotel', 'activity', 'other'].map((k) => <option key={k}>{k}</option>)}</Select></Field>
              <Field label="Responsible" htmlFor="br"><Select id="br" value={edit.responsible_member_id ?? ''} onChange={(e) => setEdit({ ...edit, responsible_member_id: e.target.value })}><option value="">—</option>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}</Select></Field>
            </div>
            <Field label="Title" htmlFor="bt"><Input id="bt" value={edit.title ?? ''} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="e.g. Hotel — 4 rooms" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Provider" htmlFor="bp"><Input id="bp" value={edit.provider ?? ''} onChange={(e) => setEdit({ ...edit, provider: e.target.value })} /></Field>
              <Field label="Booking reference" htmlFor="bref"><Input id="bref" value={edit.booking_ref ?? ''} onChange={(e) => setEdit({ ...edit, booking_ref: e.target.value })} /></Field>
              <Field label="Booking status" htmlFor="bs"><Select id="bs" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value as Booking['status'] })}>{['planned', 'reserved', 'confirmed', 'cancelled'].map((k) => <option key={k}>{k}</option>)}</Select></Field>
              <Field label="Payment status" htmlFor="bps"><Select id="bps" value={edit.payment_status} onChange={(e) => setEdit({ ...edit, payment_status: e.target.value as Booking['payment_status'] })}>{['unpaid', 'advance_paid', 'paid', 'refunded'].map((k) => <option key={k}>{k}</option>)}</Select></Field>
              <Field label="Total" htmlFor="btot"><MoneyInput id="btot" value={edit.total ?? ''} onChange={(v) => setEdit({ ...edit, total: v })} /></Field>
              <Field label="Advance paid" htmlFor="badv"><MoneyInput id="badv" value={edit.advance ?? ''} onChange={(v) => setEdit({ ...edit, advance: v })} /></Field>
              <Field label="From" htmlFor="bfrom"><Input id="bfrom" type="datetime-local" value={edit.starts_at ? toLocalInput(edit.starts_at) : ''} onChange={(e) => setEdit({ ...edit, starts_at: fromLocalInput(e.target.value) })} /></Field>
              <Field label="To" htmlFor="bto"><Input id="bto" type="datetime-local" value={edit.ends_at ? toLocalInput(edit.ends_at) : ''} onChange={(e) => setEdit({ ...edit, ends_at: fromLocalInput(e.target.value) })} /></Field>
            </div>
            <Field label="Notes" htmlFor="bn"><Textarea id="bn" value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
            <p className="text-xs muted">Amounts here are for reference only. Record what was actually paid as an expense so it reaches the ledger.</p>
          </div>
        )}
      </Sheet>
      <Sheet open={!!upload} onOpenChange={(o) => !o && setUpload(null)} title="Upload document"
        footer={<Button className="mb-1 w-full" loading={busy} disabled={!upload?.file} onClick={doUpload}>Upload</Button>}>
        {upload && (
          <div className="space-y-4">
            <Field label="File (PDF or image, max 10 MB)" htmlFor="df"><Input id="df" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="py-2" onChange={(e) => setUpload({ ...upload, file: e.target.files?.[0] ?? null })} /></Field>
            <Field label="Title" htmlFor="dt"><Input id="dt" value={upload.title} onChange={(e) => setUpload({ ...upload, title: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Kind" htmlFor="dk"><Select id="dk" value={upload.kind} onChange={(e) => setUpload({ ...upload, kind: e.target.value })}>{(['ticket', 'hotel_receipt', 'invoice', 'document', 'other'] as const).map((k) => <option key={k} value={k}>{RECEIPT_KIND_LABEL[k]}</option>)}</Select></Field>
              <Field label="Booking" htmlFor="db"><Select id="db" value={upload.booking} onChange={(e) => setUpload({ ...upload, booking: e.target.value })}><option value="">—</option>{bookings.data?.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}</Select></Field>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
