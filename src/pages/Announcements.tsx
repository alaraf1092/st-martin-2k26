import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Eye, Megaphone, Pin, Plus, Trash2 } from 'lucide-react';
import { useTour } from '@/hooks/useSession';
import { useAction, useAnnouncements, useMembers, useReads } from '@/hooks/data';
import { Badge, Button, Card, Empty, Field, Input, LoadingList, Segmented, Sheet, Textarea, Toggle } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { cn, fmtDateTime } from '@/lib/utils';

export default function Announcements() {
  const { tourId, me, isAdmin } = useTour();
  const list = useAnnouncements(tourId);
  const reads = useReads(tourId);
  const members = useMembers(tourId);
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [pinned, setPinned] = useState(false);
  const [notify, setNotify] = useState(true);
  useEffect(() => { if (params.get('new') && isAdmin) { setOpen(true); setParams({}, { replace: true }); } }, [params, isAdmin, setParams]);

  const markRead = useAction<string>((id) => supabase.rpc('mark_announcement_read', { p_announcement: id }), { invalidate: ['reads'], notify: false });
  const unread = (list.data ?? []).filter((a) => !reads.data?.some((r) => r.announcement_id === a.id && r.member_id === me.id));
  useEffect(() => { unread.forEach((a) => markRead.mutate(a.id)); }, [unread.map((a) => a.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const post = useAction<void>(() => supabase.from('announcements').insert({ tour_id: tourId, title, body, priority, is_pinned: pinned, notify, author_member_id: me.id }),
    { success: notify ? 'Published and sent to the group' : 'Published', invalidate: ['announcements'] });
  const pin = useAction<{ id: string; v: boolean }>(({ id, v }) => supabase.from('announcements').update({ is_pinned: v }).eq('id', id), { invalidate: ['announcements'], notify: false });
  const del = useAction<string>((id) => supabase.from('announcements').delete().eq('id', id), { success: 'Deleted', invalidate: ['announcements'], notify: false });
  const author = (id: string | null) => members.data?.find((m) => m.id === id)?.display_name ?? 'Admin';
  const linked = (members.data ?? []).filter((m) => m.user_id).length;

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between"><h1 className="text-3xl font-bold">Announcements</h1>{isAdmin && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New</Button>}</div>
      {list.isLoading ? <Card><LoadingList /></Card> : !list.data?.length ? <Card><Empty icon={<Megaphone />} title="No announcements yet" body="Important updates from the organisers appear here and in Telegram." /></Card> : (
        list.data.map((a) => {
          const readBy = reads.data?.filter((r) => r.announcement_id === a.id).length ?? 0;
          return (
            <Card key={a.id} className={cn(a.priority === 'urgent' && 'border-coral/60', a.priority === 'high' && 'border-sun/60')}>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {a.is_pinned && <Badge tone="info"><Pin className="h-3 w-3" />Pinned</Badge>}
                    {a.priority !== 'normal' && <Badge tone={a.priority === 'urgent' ? 'bad' : 'warn'}>{a.priority === 'urgent' ? 'Urgent' : 'High priority'}</Badge>}
                  </div>
                  <h2 className="mt-1 font-display text-xl font-semibold">{a.title}</h2>
                  <p className="text-sm muted">{author(a.author_member_id)} · {fmtDateTime(a.created_at)}</p>
                </div>
                {isAdmin && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => pin.mutate({ id: a.id, v: !a.is_pinned })}>{a.is_pinned ? 'Unpin' : 'Pin'}</Button>
                    <Button size="sm" variant="ghost" aria-label="Delete" onClick={() => confirm('Delete this announcement?') && del.mutate(a.id)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                )}
              </div>
              <p className="mt-3 whitespace-pre-line">{a.body}</p>
              {isAdmin && <p className="mt-3 flex items-center gap-1 text-xs muted"><Eye className="h-3.5 w-3.5" />Read by {readBy} of {linked}</p>}
            </Card>
          );
        })
      )}
      <Sheet open={open} onOpenChange={setOpen} title="New announcement"
        footer={<Button className="mb-1 w-full" loading={post.isPending} disabled={!title.trim() || !body.trim()}
          onClick={async () => { try { await post.mutateAsync(); setOpen(false); setTitle(''); setBody(''); setPinned(false); setPriority('normal'); } catch { /* toast */ } }}>Publish</Button>}>
        <div className="space-y-4">
          <Field label="Title" htmlFor="at"><Input id="at" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></Field>
          <Field label="Message" htmlFor="ab"><Textarea id="ab" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} className="min-h-[140px]" /></Field>
          <Segmented label="Priority" value={priority} onChange={setPriority} options={[{ value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }, { value: 'urgent', label: 'Urgent' }]} />
          <div className="divide-y hairline">
            <Toggle checked={pinned} onChange={setPinned} label="Pin to Home" />
            <Toggle checked={notify} onChange={setNotify} label="Send to Telegram and phones" />
          </div>
        </div>
      </Sheet>
    </div>
  );
}
