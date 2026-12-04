import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarPlus, MapPin, Navigation, Pencil, Star } from 'lucide-react';
import { useTour } from '@/hooks/useSession';
import { useAction, useItinerary } from '@/hooks/data';
import { Badge, Button, Card, Empty, Field, Input, LoadingList, Select, Sheet, Textarea, Toggle } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { ITINERARY_KINDS } from '@/lib/labels';
import { cn, dayKey, fmtDate, fmtTime, fromLocalInput, toLocalInput } from '@/lib/utils';
import type { ItineraryItem } from '@/lib/types';

const mapsLink = (i: ItineraryItem) => i.maps_url || (i.location_name ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(i.location_name)}` : null);

export default function Itinerary() {
  const { tourId, isAdmin, userId } = useTour();
  const items = useItinerary(tourId);
  const [params, setParams] = useSearchParams();
  const [edit, setEdit] = useState<Partial<ItineraryItem> | null>(null);
  useEffect(() => { if (params.get('new') && isAdmin) { setEdit({ kind: 'other' }); setParams({}, { replace: true }); } }, [params, isAdmin, setParams]);

  const now = Date.now();
  const today = dayKey(new Date().toISOString());
  const { todays, upcoming, done } = useMemo(() => {
    const all = items.data ?? [];
    return {
      todays: all.filter((i) => dayKey(i.starts_at) === today),
      upcoming: all.filter((i) => dayKey(i.starts_at) > today),
      done: all.filter((i) => dayKey(i.starts_at) < today),
    };
  }, [items.data, today]);

  const save = useAction<Partial<ItineraryItem>>((v) => {
    const row = { tour_id: tourId, kind: v.kind, title: v.title, starts_at: v.starts_at, ends_at: v.ends_at || null, location_name: v.location_name || null,
      maps_url: v.maps_url || null, notes: v.notes || null, is_important: !!v.is_important, is_cancelled: !!v.is_cancelled, updated_by: userId };
    return v.id ? supabase.from('itinerary_items').update(row).eq('id', v.id).select().single() : supabase.from('itinerary_items').insert(row).select().single();
  }, { success: 'Itinerary saved', invalidate: ['itinerary'] });
  const del = useAction<string>((id) => supabase.from('itinerary_items').delete().eq('id', id), { success: 'Removed', invalidate: ['itinerary'], notify: false });

  function Item({ i }: { i: ItineraryItem }) {
    const live = new Date(i.starts_at).getTime() <= now && now <= new Date(i.ends_at ?? i.starts_at).getTime() + 3600_000;
    const link = mapsLink(i);
    return (
      <li className="relative pl-8">
        <span className={cn('absolute left-[7px] top-1.5 h-3 w-3 rounded-full border-2', i.is_cancelled ? 'border-coral bg-transparent' : live ? 'border-lagoon bg-lagoon shadow-[0_0_0_4px_rgba(43,196,180,.25)]' : 'border-lagoon bg-[rgb(var(--bg))]')} aria-hidden />
        <div className={cn('pb-5', i.is_cancelled && 'opacity-60')}>
          <p className="text-sm muted">{fmtTime(i.starts_at)}{i.ends_at ? ` – ${fmtTime(i.ends_at)}` : ''} · {ITINERARY_KINDS[i.kind] ?? i.kind}</p>
          <p className={cn('font-display text-lg font-semibold', i.is_cancelled && 'line-through')}>
            {i.is_important && <Star className="mr-1 inline h-4 w-4 fill-sun text-sun" aria-label="Important" />}{i.title}
            {live && !i.is_cancelled && <Badge tone="info" className="ml-2 align-middle">Now</Badge>}
            {i.is_cancelled && <Badge tone="bad" className="ml-2 align-middle">Cancelled</Badge>}
          </p>
          {i.location_name && <p className="flex items-center gap-1 text-sm"><MapPin className="h-3.5 w-3.5 muted" aria-hidden />{i.location_name}</p>}
          {i.notes && <p className="mt-1 whitespace-pre-line text-sm muted">{i.notes}</p>}
          <div className="mt-2 flex gap-2">
            {link && <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-lagoon/15 px-2.5 py-1 text-sm font-semibold text-[rgb(var(--accent))]"><Navigation className="h-3.5 w-3.5" />Open in Maps</a>}
            {isAdmin && <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEdit(i)}>Edit</Button>}
          </div>
        </div>
      </li>
    );
  }
  function Day({ list }: { list: ItineraryItem[] }) {
    const byDay = new Map<string, ItineraryItem[]>();
    list.forEach((i) => byDay.set(dayKey(i.starts_at), [...(byDay.get(dayKey(i.starts_at)) ?? []), i]));
    return <>{[...byDay.entries()].map(([d, l]) => (
      <div key={d} className="mb-2">
        <p className="mb-2 text-sm font-semibold">{fmtDate(l[0].starts_at, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <ol className="relative before:absolute before:bottom-2 before:left-[12px] before:top-2 before:w-px before:bg-[rgb(var(--line))]">{l.map((i) => <Item key={i.id} i={i} />)}</ol>
      </div>
    ))}</>;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <h1 className="text-3xl font-bold">Itinerary</h1>
        {isAdmin && <Button size="sm" icon={<CalendarPlus className="h-4 w-4" />} onClick={() => setEdit({ kind: 'other' })}>Add item</Button>}
      </div>
      {items.isLoading ? <Card><LoadingList /></Card> : !items.data?.length ? (
        <Card><Empty icon={<CalendarPlus />} title="No plans yet" body="Admins add departure, ship, check-in, meals and the Chera Dwip trip here once they're confirmed. Changes notify everyone." /></Card>
      ) : (
        <>
          <Card><h2 className="mb-3 text-lg font-semibold">Today</h2>{todays.length ? <Day list={todays} /> : <p className="text-sm muted">Nothing scheduled today.</p>}</Card>
          {upcoming.length > 0 && <Card><h2 className="mb-3 text-lg font-semibold">Upcoming</h2><Day list={upcoming} /></Card>}
          {done.length > 0 && <Card><h2 className="mb-3 text-lg font-semibold">Completed</h2><Day list={done} /></Card>}
        </>
      )}
      <Sheet open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? 'Edit itinerary item' : 'Add itinerary item'}
        description={edit?.id ? 'Changing the time, place or cancelling notifies the group.' : undefined}
        footer={<div className="flex gap-2 pb-1">
          {edit?.id && <Button variant="ghost" onClick={async () => { await del.mutateAsync(edit.id!); setEdit(null); }}>Delete</Button>}
          <Button className="flex-1" loading={save.isPending} disabled={!edit?.title || !edit?.starts_at}
            onClick={async () => { try { await save.mutateAsync(edit!); setEdit(null); } catch { /* toast */ } }}>Save</Button>
        </div>}>
        {edit && (
          <div className="space-y-4">
            <Field label="Type" htmlFor="kind"><Select id="kind" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>{Object.entries(ITINERARY_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Title" htmlFor="t"><Input id="t" value={edit.title ?? ''} onChange={(e) => setEdit({ ...edit, title: e.target.value })} maxLength={120} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Starts" htmlFor="s"><Input id="s" type="datetime-local" value={edit.starts_at ? toLocalInput(edit.starts_at) : ''} onChange={(e) => setEdit({ ...edit, starts_at: fromLocalInput(e.target.value) ?? undefined })} /></Field>
              <Field label="Ends" htmlFor="e"><Input id="e" type="datetime-local" value={edit.ends_at ? toLocalInput(edit.ends_at) : ''} onChange={(e) => setEdit({ ...edit, ends_at: fromLocalInput(e.target.value) })} /></Field>
            </div>
            <Field label="Meeting place / location" htmlFor="l"><Input id="l" value={edit.location_name ?? ''} onChange={(e) => setEdit({ ...edit, location_name: e.target.value })} /></Field>
            <Field label="Google Maps link" htmlFor="m" hint="Optional — otherwise we search for the location name."><Input id="m" type="url" placeholder="https://maps.app.goo.gl/…" value={edit.maps_url ?? ''} onChange={(e) => setEdit({ ...edit, maps_url: e.target.value })} /></Field>
            <Field label="Notes" htmlFor="n"><Textarea id="n" value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} maxLength={1000} /></Field>
            <Toggle checked={!!edit.is_important} onChange={(v) => setEdit({ ...edit, is_important: v })} label="Important reminder" />
            {edit.id && <Toggle checked={!!edit.is_cancelled} onChange={(v) => setEdit({ ...edit, is_cancelled: v })} label="Cancelled" />}
          </div>
        )}
      </Sheet>
    </div>
  );
}
