import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Lock, Plus, Vote, X } from 'lucide-react';
import { useTour } from '@/hooks/useSession';
import { useAction, usePollResults, usePolls } from '@/hooks/data';
import { Badge, Button, Card, Empty, Field, Input, LoadingList, Sheet, Textarea, Toggle } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { cn, fmtDateTime, fromLocalInput, relativeTime } from '@/lib/utils';
import type { Poll } from '@/lib/types';

function PollCard({ poll }: { poll: Poll }) {
  const { me, isAdmin } = useTour();
  const res = usePollResults(poll.id);
  const closed = !!poll.closed_at || (!!poll.closes_at && new Date(poll.closes_at) <= new Date());
  const mine = (res.data ?? []).filter((r) => r.my_vote).map((r) => r.option_id);
  const [pick, setPick] = useState<string[]>([]);
  useEffect(() => setPick(mine), [res.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = (res.data ?? []).reduce((s, r) => s + r.votes, 0);
  const vote = useAction<string[]>((ids) => supabase.rpc('cast_vote', { p_poll: poll.id, p_option_ids: ids }), { success: 'Vote saved', invalidate: ['poll_results'], notify: false });
  const close = useAction<void>(() => supabase.rpc('close_poll', { p_poll: poll.id }), { success: 'Poll closed', invalidate: ['polls'], notify: false });
  const voted = mine.length > 0;
  const locked = closed || (voted && !poll.allow_vote_change);
  const changed = pick.slice().sort().join() !== mine.slice().sort().join();
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">{poll.question}</h2>
          {poll.description && <p className="text-sm muted">{poll.description}</p>}
          <div className="mt-1 flex flex-wrap gap-1.5">
            {closed ? <Badge tone="muted"><Lock className="h-3 w-3" />Closed</Badge> : poll.closes_at ? <Badge tone="warn">Closes {fmtDateTime(poll.closes_at)}</Badge> : <Badge tone="info">Open</Badge>}
            {poll.multiple_choice && <Badge>Pick several</Badge>}
            {poll.is_anonymous && <Badge>Anonymous</Badge>}
            <span className="text-xs muted">{relativeTime(poll.created_at)}</span>
          </div>
        </div>
        {!closed && (isAdmin || poll.created_by_member === me.id) && <Button size="sm" variant="ghost" onClick={() => close.mutate()}>Close</Button>}
      </div>
      {res.isLoading ? <LoadingList rows={2} /> : (
        <ul className="mt-3 space-y-2">
          {res.data?.map((o) => {
            const pct = total ? Math.round((o.votes * 100) / total) : 0;
            const on = pick.includes(o.option_id);
            return (
              <li key={o.option_id}>
                <button type="button" disabled={locked} onClick={() => setPick(poll.multiple_choice ? (on ? pick.filter((x) => x !== o.option_id) : [...pick, o.option_id]) : [o.option_id])}
                  role={poll.multiple_choice ? 'checkbox' : 'radio'} aria-checked={on}
                  className={cn('relative w-full overflow-hidden rounded-xl border px-3 py-2.5 text-left transition-colors', on ? 'border-lagoon' : 'hairline', !locked && 'hover:bg-[rgb(var(--surface-2))]')}>
                  <span className="absolute inset-y-0 left-0 bg-lagoon/15 transition-[width] duration-500" style={{ width: `${pct}%` }} aria-hidden />
                  <span className="relative flex items-center gap-2">
                    <span className={cn('grid h-5 w-5 place-items-center rounded-full border', on ? 'border-lagoon bg-lagoon text-abyss' : 'hairline')}>{on && <Check className="h-3 w-3" />}</span>
                    <span className="flex-1 font-medium">{o.label}</span>
                    <span className="text-sm font-semibold">{o.votes} · {pct}%</span>
                  </span>
                  {o.voters && o.voters.length > 0 && <span className="relative mt-1 block pl-7 text-xs muted">{o.voters.join(', ')}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {!locked && changed && pick.length > 0 && <Button className="mt-3" loading={vote.isPending} onClick={() => vote.mutate(pick)}>{voted ? 'Change my vote' : 'Vote'}</Button>}
      {voted && !poll.allow_vote_change && !closed && <p className="mt-2 text-xs muted">Votes are final in this poll.</p>}
    </Card>
  );
}

export default function Polls() {
  const { tourId, isAdmin, settings } = useTour();
  const polls = usePolls(tourId);
  const [params, setParams] = useSearchParams();
  const canCreate = isAdmin || settings.allow_member_polls;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [desc, setDesc] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const [anon, setAnon] = useState(false);
  const [change, setChange] = useState(true);
  const [deadline, setDeadline] = useState('');
  useEffect(() => { if (params.get('new') && canCreate) { setOpen(true); setParams({}, { replace: true }); } }, [params, canCreate, setParams]);
  const create = useAction<void>(() => supabase.rpc('create_poll', {
    p_tour: tourId, p_question: q, p_options: opts.filter((o) => o.trim()), p_description: desc || null, p_multiple: multi, p_anonymous: anon,
    p_allow_change: change, p_closes_at: fromLocalInput(deadline),
  }), { success: 'Poll started', invalidate: ['polls'], notify: false });

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between"><h1 className="text-3xl font-bold">Polls</h1>{canCreate && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>New poll</Button>}</div>
      {polls.isLoading ? <Card><LoadingList /></Card> : !polls.data?.length ? <Card><Empty icon={<Vote />} title="No polls yet" body="Which hotel? BBQ night? Departure time? Ask the group and see results live." /></Card>
        : polls.data.map((p) => <PollCard key={p.id} poll={p} />)}
      <Sheet open={open} onOpenChange={setOpen} title="New poll"
        footer={<Button className="mb-1 w-full" loading={create.isPending} disabled={q.trim().length < 3 || opts.filter((o) => o.trim()).length < 2}
          onClick={async () => { try { await create.mutateAsync(); setOpen(false); setQ(''); setDesc(''); setOpts(['', '']); } catch { /* toast */ } }}>Start poll</Button>}>
        <div className="space-y-4">
          <Field label="Question" htmlFor="q"><Input id="q" value={q} onChange={(e) => setQ(e.target.value)} maxLength={200} placeholder="Should we arrange a BBQ night?" /></Field>
          <Field label="Details (optional)" htmlFor="d"><Textarea id="d" value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} className="min-h-[60px]" /></Field>
          <div className="space-y-2">
            <p className="text-sm font-semibold">Options</p>
            {opts.map((o, i) => (
              <div key={i} className="flex gap-2">
                <Input aria-label={`Option ${i + 1}`} value={o} onChange={(e) => setOpts(opts.map((x, j) => (j === i ? e.target.value : x)))} maxLength={100} />
                {opts.length > 2 && <button type="button" aria-label="Remove option" onClick={() => setOpts(opts.filter((_, j) => j !== i))}><X className="h-4 w-4" /></button>}
              </div>
            ))}
            {opts.length < 12 && <Button size="sm" variant="quiet" onClick={() => setOpts([...opts, ''])}>Add option</Button>}
          </div>
          <Field label="Voting deadline (optional)" htmlFor="dl"><Input id="dl" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
          <div className="divide-y hairline">
            <Toggle checked={multi} onChange={setMulti} label="Allow several choices" />
            <Toggle checked={anon} onChange={setAnon} label="Anonymous" description="Show counts only, not who voted." />
            <Toggle checked={change} onChange={setChange} label="Members can change their vote" />
          </div>
        </div>
      </Sheet>
    </div>
  );
}
