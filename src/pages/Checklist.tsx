import { useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { useTour } from '@/hooks/useSession';
import { useAction, useChecklist, useMembers, useProgress } from '@/hooks/data';
import { Avatar, Button, Card, Empty, Input, LoadingList, Progress, SectionTitle, Select } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

export default function Checklist() {
  const { tourId, me, isAdmin, userId } = useTour();
  const items = useChecklist(tourId);
  const progress = useProgress(tourId);
  const members = useMembers(tourId);
  const [newItem, setNewItem] = useState('');
  const [shared, setShared] = useState(false);
  const inv = ['progress', 'checklist'];
  const toggle = useAction<{ item: string; member: string; on: boolean }>(({ item, member, on }) =>
    on ? supabase.from('checklist_progress').insert({ item_id: item, member_id: member }) : supabase.from('checklist_progress').delete().eq('item_id', item).eq('member_id', member),
  { invalidate: inv, notify: false });
  const add = useAction<void>(() => supabase.from('checklist_items').insert({
    tour_id: tourId, title: newItem.trim(), is_shared: shared, owner_member_id: shared || isAdmin ? null : me.id, created_by: userId,
  }), { success: 'Added', invalidate: inv, notify: false });
  const assign = useAction<{ id: string; member: string | null }>(({ id, member }) => supabase.from('checklist_items').update({ assigned_member_id: member }).eq('id', id), { invalidate: inv, notify: false });
  const remove = useAction<string>((id) => supabase.from('checklist_items').delete().eq('id', id), { invalidate: inv, notify: false });

  const all = items.data ?? [];
  const personal = all.filter((i) => !i.is_shared);
  const sharedItems = all.filter((i) => i.is_shared);
  const done = (item: string, member: string) => !!progress.data?.some((p) => p.item_id === item && p.member_id === member);
  const myDone = personal.filter((i) => done(i.id, me.id)).length;
  const active = (members.data ?? []).filter((m) => m.participation_status !== 'withdrawn');
  const groupPersonal = personal.filter((i) => !i.owner_member_id);
  const groupTotal = groupPersonal.length * active.length + sharedItems.length;
  const groupDone = groupPersonal.reduce((s, i) => s + active.filter((m) => done(i.id, m.id)).length, 0) + sharedItems.filter((i) => progress.data?.some((p) => p.item_id === i.id)).length;

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold">Packing checklist</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card><p className="text-sm muted">My packing</p><p className="font-display text-2xl font-bold">{myDone} / {personal.length}</p><Progress value={myDone} max={personal.length || 1} className="mt-2" tone="seagrass" label="My packing progress" /></Card>
        <Card><p className="text-sm muted">Whole group</p><p className="font-display text-2xl font-bold">{groupTotal ? Math.round((groupDone * 100) / groupTotal) : 0}%</p><Progress value={groupDone} max={groupTotal || 1} className="mt-2" label="Group preparation progress" /></Card>
      </div>
      <Card>
        <SectionTitle>My items</SectionTitle>
        {items.isLoading ? <LoadingList rows={5} /> : (
          <ul className="divide-y hairline">
            {personal.map((i) => {
              const on = done(i.id, me.id);
              return (
                <li key={i.id} className="flex items-center gap-3 py-2.5">
                  <button type="button" role="checkbox" aria-checked={on} onClick={() => toggle.mutate({ item: i.id, member: me.id, on: !on })}
                    className={cn('grid h-7 w-7 place-items-center rounded-lg border-2 transition-colors', on ? 'border-seagrass bg-seagrass text-white' : 'hairline')}>{on && <Check className="h-4 w-4" />}</button>
                  <span className={cn('flex-1', on && 'muted line-through')}>{i.title}</span>
                  {(i.owner_member_id === me.id || (isAdmin && !i.owner_member_id)) && <button type="button" aria-label={`Delete ${i.title}`} onClick={() => remove.mutate(i.id)} className="muted hover:text-coral"><Trash2 className="h-4 w-4" /></button>}
                  {!i.owner_member_id && <span className="hidden text-xs muted sm:inline">{active.filter((m) => done(i.id, m.id)).length}/{active.length} packed</span>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card>
        <SectionTitle>Shared group items</SectionTitle>
        {!sharedItems.length ? <Empty title="No shared items" /> : (
          <ul className="divide-y hairline">
            {sharedItems.map((i) => {
              const by = progress.data?.find((p) => p.item_id === i.id);
              const owner = members.data?.find((m) => m.id === i.assigned_member_id);
              const canTick = isAdmin || i.assigned_member_id === me.id;
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <button type="button" role="checkbox" aria-checked={!!by} disabled={!canTick} onClick={() => toggle.mutate({ item: i.id, member: by?.member_id ?? me.id, on: !by })}
                    className={cn('grid h-7 w-7 place-items-center rounded-lg border-2 disabled:opacity-40', by ? 'border-seagrass bg-seagrass text-white' : 'hairline')}>{by && <Check className="h-4 w-4" />}</button>
                  <span className={cn('flex-1', by && 'muted line-through')}>{i.title}</span>
                  {isAdmin ? (
                    <Select aria-label={`Assign ${i.title}`} className="h-9 w-36 text-sm" value={i.assigned_member_id ?? ''} onChange={(e) => assign.mutate({ id: i.id, member: e.target.value || null })}>
                      <option value="">Unassigned</option>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}
                    </Select>
                  ) : owner ? <span className="flex items-center gap-1.5 text-sm"><Avatar name={owner.display_name} initials={owner.initials} color={owner.avatar_color} size={22} />{owner.display_name}</span> : <span className="text-sm muted">Unassigned</span>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (newItem.trim()) add.mutate(undefined, { onSuccess: () => setNewItem('') }); }}>
          <Input aria-label="New item" placeholder="Add an item…" value={newItem} onChange={(e) => setNewItem(e.target.value)} maxLength={80} className="min-w-0 flex-1" />
          {isAdmin && <Select aria-label="Item type" className="w-40" value={shared ? 'shared' : 'personal'} onChange={(e) => setShared(e.target.value === 'shared')}><option value="personal">Everyone packs</option><option value="shared">Shared item</option></Select>}
          <Button type="submit" icon={<Plus className="h-4 w-4" />} loading={add.isPending}>Add</Button>
        </form>
        <p className="mt-2 text-xs muted">{isAdmin ? '"Everyone packs" items appear on every member\'s list.' : 'Items you add are only on your own list.'}</p>
      </Card>
    </div>
  );
}
