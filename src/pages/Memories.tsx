import { useEffect, useRef, useState } from 'react';
import { Download, ImagePlus, Images, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { useTour } from '@/hooks/useSession';
import { useAction, useMembers, useMemories, useReactions } from '@/hooks/data';
import { Avatar, Button, Card, Empty, Field, Input, Sheet, Skeleton } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { signedUrl, uploadFile } from '@/lib/storage';
import { errorMessage } from '@/lib/errors';
import { cn, dayKey, fmtDate, relativeTime } from '@/lib/utils';
import type { MemoryPost } from '@/lib/types';

const EMOJIS = ['❤️', '😂', '😍', '🔥', '🌊', '👏'];

function Photo({ post, onOpen }: { post: MemoryPost; onOpen: (url: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { signedUrl('memories', post.image_path, 3600).then(setUrl).catch(() => setUrl(null)); }, [post.image_path]);
  return url ? (
    <button type="button" onClick={() => onOpen(url)} className="block w-full overflow-hidden rounded-xl" aria-label={post.caption ?? 'Open photo'}>
      <img src={url} alt={post.caption ?? ''} loading="lazy" className="w-full object-cover" style={post.width && post.height ? { aspectRatio: `${post.width}/${post.height}` } : undefined} />
    </button>
  ) : <Skeleton className="aspect-[4/3] w-full rounded-xl" />;
}

export default function Memories() {
  const { tourId, me, isAdmin, settings } = useTour();
  const posts = useMemories(tourId);
  const reactions = useReactions(tourId);
  const members = useMembers(tourId);
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<File | null>(null);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<string | null>(null);
  const react = useAction<{ post: string; emoji: string; on: boolean }>(({ post, emoji, on }) =>
    on ? supabase.from('memory_reactions').insert({ post_id: post, member_id: me.id, emoji }) : supabase.from('memory_reactions').delete().eq('post_id', post).eq('member_id', me.id).eq('emoji', emoji),
  { invalidate: ['reactions'], notify: false });
  const del = useAction<MemoryPost>(async (p) => { await supabase.storage.from('memories').remove([p.image_path]); return supabase.from('memory_posts').delete().eq('id', p.id); }, { success: 'Photo removed', invalidate: ['memories'], notify: false });

  async function upload() {
    if (!pending) return;
    setBusy(true);
    try {
      const up = await uploadFile('memories', tourId, me.id, pending, { maxSide: 1600, targetKb: settings.memory_max_upload_kb });
      const { error } = await supabase.from('memory_posts').insert({ tour_id: tourId, member_id: me.id, image_path: up.path, width: up.width, height: up.height, caption: caption.trim() || null });
      if (error) throw error;
      toast.success('Photo added to the wall');
      setPending(null); setCaption('');
      qc.invalidateQueries({ queryKey: ['memories', tourId] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }

  if (!settings.memory_wall_enabled) return <Card><Empty icon={<Images />} title="The memory wall is switched off" /></Card>;
  const byDay = new Map<string, MemoryPost[]>();
  (posts.data ?? []).forEach((p) => byDay.set(dayKey(p.created_at), [...(byDay.get(dayKey(p.created_at)) ?? []), p]));

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <h1 className="text-3xl font-bold">Memory wall</h1>
        <Button size="sm" icon={<ImagePlus className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>Add photo</Button>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { setPending(e.target.files?.[0] ?? null); e.target.value = ''; }} />
      </div>
      <p className="text-sm muted">Private to tour members. Photos are compressed to about {settings.memory_max_upload_kb} KB to stay within free storage.</p>
      {posts.isLoading ? <div className="grid grid-cols-2 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-square rounded-xl" />)}</div>
        : !posts.data?.length ? <Card><Empty icon={<Images />} title="No photos yet" body="Sunsets, seafood, Chera Dwip — share the best moments here." /></Card>
          : [...byDay.entries()].map(([d, list]) => (
            <section key={d}>
              <h2 className="mb-2 text-sm font-semibold muted">{fmtDate(list[0].created_at, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
              <div className="columns-2 gap-3 md:columns-3 [&>*]:mb-3">
                {list.map((p) => {
                  const author = members.data?.find((m) => m.id === p.member_id);
                  const rs = (reactions.data ?? []).filter((r) => r.post_id === p.id);
                  return (
                    <figure key={p.id} className="surface break-inside-avoid rounded-2xl p-2">
                      <Photo post={p} onOpen={setViewer} />
                      <figcaption className="px-1 pt-2">
                        {p.caption && <p className="text-sm">{p.caption}</p>}
                        <div className="mt-1 flex items-center gap-1.5 text-xs muted">
                          {author && <Avatar name={author.display_name} initials={author.initials} color={author.avatar_color} path={author.avatar_path} size={18} />}
                          <span className="flex-1 truncate">{author?.display_name} · {relativeTime(p.created_at)}</span>
                          {(p.member_id === me.id || isAdmin) && <button type="button" aria-label="Delete photo" onClick={() => confirm('Delete this photo?') && del.mutate(p)}><Trash2 className="h-3.5 w-3.5" /></button>}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {EMOJIS.map((e) => {
                            const n = rs.filter((r) => r.emoji === e).length;
                            const mine = rs.some((r) => r.emoji === e && r.member_id === me.id);
                            if (!n && !mine) return <button type="button" key={e} className="rounded-full px-1.5 text-sm opacity-40 hover:opacity-100" aria-label={`React ${e}`} onClick={() => react.mutate({ post: p.id, emoji: e, on: true })}>{e}</button>;
                            return <button type="button" key={e} onClick={() => react.mutate({ post: p.id, emoji: e, on: !mine })} aria-pressed={mine}
                              className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', mine ? 'bg-lagoon/25' : 'bg-[rgb(var(--surface-2))]')}>{e} {n}</button>;
                          })}
                        </div>
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            </section>
          ))}
      <Sheet open={!!pending} onOpenChange={(o) => !o && setPending(null)} title="Add to the memory wall"
        footer={<Button className="mb-1 w-full" loading={busy} onClick={upload}>Share with the group</Button>}>
        {pending && <img src={URL.createObjectURL(pending)} alt="Preview" className="mb-4 max-h-72 w-full rounded-xl object-contain" />}
        <Field label="Caption (optional)" htmlFor="cap"><Input id="cap" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={500} /></Field>
      </Sheet>
      <Sheet open={!!viewer} onOpenChange={(o) => !o && setViewer(null)} title="Photo" wide
        footer={viewer ? <a href={viewer} download className="mb-1 flex h-11 items-center justify-center gap-2 rounded-xl bg-lagoon font-semibold text-abyss"><Download className="h-4 w-4" />Download</a> : undefined}>
        {viewer && <img src={viewer} alt="" className="w-full rounded-xl" />}
      </Sheet>
    </div>
  );
}
