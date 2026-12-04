import { useEffect, useState } from 'react';
import { Copy, KeyRound, RefreshCw, ShieldCheck, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { useTour } from '@/hooks/useSession';
import { useAction, useAudit, useEvents, useMembers, useRoles } from '@/hooks/data';
import { Avatar, Badge, Button, Card, ConfirmDialog, Field, Input, Money, SectionTitle, Segmented, Select, Sheet, StatusBadge, Textarea, Toggle } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { ROLE_LABEL } from '@/lib/labels';
import { fmtDateTime, fromLocalInput, toLocalInput } from '@/lib/utils';
import type { Member, Participation } from '@/lib/types';

type Tab = 'tour' | 'members' | 'notifications' | 'audit';

export default function Admin() {
  const { tourId, tour, settings, isSuperAdmin, me } = useTour();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('tour');
  const members = useMembers(tourId);
  const roles = useRoles(tourId);
  const events = useEvents(tourId, tab === 'notifications');
  const audit = useAudit(tourId, tab === 'audit');
  const [t, setT] = useState(tour);
  const [s, setS] = useState(settings);
  const [editM, setEditM] = useState<Partial<Member> | null>(null);
  const [invite, setInvite] = useState<{ name: string; code: string } | null>(null);
  const [unlink, setUnlink] = useState<Member | null>(null);
  const [integrity, setIntegrity] = useState<any>(null);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  useEffect(() => setT(tour), [tour]);
  useEffect(() => setS(settings), [settings]);
  const refresh = () => qc.invalidateQueries({ predicate: (q) => ['tour', 'members', 'roles', 'figures', 'my_tours', 'summary'].includes(String(q.queryKey[0])) });

  async function saveTour() {
    const { error: e1 } = await supabase.from('tours').update({
      name: t.name, tagline: t.tagline, destination: t.destination, departure_at: t.departure_at, return_at: t.return_at, contribution_due_at: t.contribution_due_at,
    }).eq('id', tourId);
    if (e1) return toast.error(errorMessage(e1));
    const { error: e2 } = await supabase.from('tour_settings').update({
      telegram_enabled: s.telegram_enabled, push_enabled: s.push_enabled, allow_member_expense_claims: s.allow_member_expense_claims, allow_member_polls: s.allow_member_polls,
      memory_wall_enabled: s.memory_wall_enabled, memory_max_upload_kb: s.memory_max_upload_kb, hero_image_url: s.hero_image_url || null, meeting_point: s.meeting_point || null,
      emergency_info: s.emergency_info || null, budget_alert_thresholds: s.budget_alert_thresholds, reminder_days_before_due: s.reminder_days_before_due,
    }).eq('tour_id', tourId);
    if (e2) return toast.error(errorMessage(e2));
    toast.success('Tour settings saved'); refresh();
  }

  const upsertMember = useAction<Partial<Member>>((m) => supabase.rpc('admin_upsert_member', {
    p_tour: tourId, p_member: m.id ?? null, p_display_name: m.display_name, p_participation: m.participation_status ?? 'confirmed', p_avatar_color: m.avatar_color ?? null, p_sort_order: m.sort_order ?? null,
  }), { success: 'Member saved', invalidate: ['members', 'figures', 'summary', 'tour'], notify: false });
  const setRole = useAction<{ member: string; role: string; grant: boolean }>(({ member, role, grant }) => supabase.rpc('set_member_role', { p_member: member, p_role: role, p_grant: grant }), { success: 'Role updated', invalidate: ['roles', 'my_tours'], notify: false });
  const unlinkA = useAction<{ id: string; reason: string }>(({ id, reason }) => supabase.rpc('unlink_member_account', { p_member: id, p_reason: reason }), { success: 'Account unlinked', invalidate: ['members', 'roles'], notify: false });

  async function makeInvite(m: Member) {
    const { data, error } = await supabase.rpc('create_invite', { p_member: m.id });
    if (error) return toast.error(errorMessage(error));
    setInvite({ name: m.display_name, code: data as string });
  }
  async function testNotification() {
    const { error } = await supabase.rpc('send_test_notification', { p_tour: tourId });
    if (error) return toast.error(errorMessage(error));
    await supabase.functions.invoke('dispatch-notifications', { body: { trigger: 'test' } }).catch(() => {});
    toast.success('Test sent — check Telegram and your phone');
    setTimeout(() => events.refetch(), 2500);
  }
  async function checkIntegrity() {
    const { data, error } = await supabase.rpc('ledger_integrity', { p_tour: tourId });
    if (error) return toast.error(errorMessage(error));
    setIntegrity(data);
  }
  async function restore() {
    if (!restoreFile) return;
    try {
      const json = JSON.parse(await restoreFile.text());
      const { data, error } = await supabase.rpc('import_tour_backup', { p_backup: json, p_link_member_name: me.display_name });
      if (error) throw error;
      toast.success('Backup restored into a new, locked copy of the tour. Switch to it from Settings.');
      qc.invalidateQueries({ queryKey: ['my_tours'] });
      console.info('restored tour', data);
      setRestoreFile(null);
    } catch (e) { toast.error(errorMessage(e)); }
  }

  if (!isSuperAdmin) return <Card><p>Only a super admin can open the admin panel.</p></Card>;
  const rolesOf = (id: string) => (roles.data ?? []).filter((r) => r.member_id === id).map((r) => r.role);
  const inviteLink = invite ? `${location.origin}${import.meta.env.BASE_URL}?invite=${invite.code}` : '';

  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-bold">Admin</h1>
      <Segmented label="Section" value={tab} onChange={setTab} options={[{ value: 'tour', label: 'Tour' }, { value: 'members', label: 'Members & roles' }, { value: 'notifications', label: 'Notifications' }, { value: 'audit', label: 'Audit & backup' }]} />

      {tab === 'tour' && (
        <>
          <Card className="space-y-4">
            <SectionTitle>Tour</SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" htmlFor="tn"><Input id="tn" value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} maxLength={80} /></Field>
              <Field label="Destination" htmlFor="td"><Input id="td" value={t.destination ?? ''} onChange={(e) => setT({ ...t, destination: e.target.value })} /></Field>
              <Field label="Tagline" htmlFor="tt" className="sm:col-span-2"><Input id="tt" value={t.tagline ?? ''} onChange={(e) => setT({ ...t, tagline: e.target.value })} maxLength={160} /></Field>
              <Field label="Departure" htmlFor="tdep" hint="Bangladesh time — drives the countdown"><Input id="tdep" type="datetime-local" value={t.departure_at ? toLocalInput(t.departure_at) : ''} onChange={(e) => setT({ ...t, departure_at: fromLocalInput(e.target.value) })} /></Field>
              <Field label="Return" htmlFor="tret"><Input id="tret" type="datetime-local" value={t.return_at ? toLocalInput(t.return_at) : ''} onChange={(e) => setT({ ...t, return_at: fromLocalInput(e.target.value) })} /></Field>
              <Field label="Contribution deadline" htmlFor="tdue" hint="Reminders go out before this date"><Input id="tdue" type="datetime-local" value={t.contribution_due_at ? toLocalInput(t.contribution_due_at) : ''} onChange={(e) => setT({ ...t, contribution_due_at: fromLocalInput(e.target.value) })} /></Field>
              <Field label="Reminder days before deadline" htmlFor="trem"><Input id="trem" value={s.reminder_days_before_due.join(', ')} onChange={(e) => setS({ ...s, reminder_days_before_due: e.target.value.split(',').map((x) => parseInt(x)).filter((x) => x > 0 && x < 60) })} /></Field>
            </div>
          </Card>
          <Card className="space-y-2">
            <SectionTitle>Features & content</SectionTitle>
            <div className="divide-y hairline">
              <Toggle checked={s.telegram_enabled} onChange={(v) => setS({ ...s, telegram_enabled: v })} label="Telegram group notifications" />
              <Toggle checked={s.push_enabled} onChange={(v) => setS({ ...s, push_enabled: v })} label="Phone push notifications" />
              <Toggle checked={s.allow_member_expense_claims} onChange={(v) => setS({ ...s, allow_member_expense_claims: v })} label="Members can claim expenses" />
              <Toggle checked={s.allow_member_polls} onChange={(v) => setS({ ...s, allow_member_polls: v })} label="Members can start polls" />
              <Toggle checked={s.memory_wall_enabled} onChange={(v) => setS({ ...s, memory_wall_enabled: v })} label="Memory wall" />
            </div>
            <div className="grid gap-4 pt-2 sm:grid-cols-2">
              <Field label="Budget alert thresholds (%)" htmlFor="thr"><Input id="thr" value={s.budget_alert_thresholds.join(', ')} onChange={(e) => setS({ ...s, budget_alert_thresholds: e.target.value.split(',').map((x) => parseInt(x)).filter((x) => x > 0 && x <= 200) })} /></Field>
              <Field label="Memory photo size (KB)" htmlFor="mkb"><Input id="mkb" type="number" min={100} max={5000} value={s.memory_max_upload_kb} onChange={(e) => setS({ ...s, memory_max_upload_kb: +e.target.value })} /></Field>
              <Field label="Hero photo URL" htmlFor="hero" hint="Use a photo you own or one with a licence that allows it." className="sm:col-span-2"><Input id="hero" type="url" value={s.hero_image_url ?? ''} onChange={(e) => setS({ ...s, hero_image_url: e.target.value })} placeholder="https://…" /></Field>
              <Field label="Emergency information" htmlFor="em" className="sm:col-span-2"><Textarea id="em" value={s.emergency_info ?? ''} onChange={(e) => setS({ ...s, emergency_info: e.target.value })} placeholder="Who to call, nearest clinic, hotel desk number…" /></Field>
            </div>
          </Card>
          <Button size="lg" className="w-full" onClick={saveTour}>Save tour settings</Button>
        </>
      )}

      {tab === 'members' && (
        <Card>
          <SectionTitle action={<Button size="sm" icon={<UserPlus className="h-4 w-4" />} onClick={() => setEditM({ participation_status: 'confirmed' })}>Add member</Button>}>Members & roles</SectionTitle>
          <ul className="divide-y hairline">
            {members.data?.map((m) => {
              const r = rolesOf(m.id);
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                  <Avatar name={m.display_name} initials={m.initials} color={m.avatar_color} path={m.avatar_path} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{m.display_name} {r.map((x) => <Badge key={x} tone="info" className="ml-1">{ROLE_LABEL[x as keyof typeof ROLE_LABEL]}</Badge>)}</p>
                    <p className="text-sm muted">{m.user_id ? 'Account linked' : 'Not joined yet'} · {m.participation_status}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {!m.user_id && <Button size="sm" variant="secondary" icon={<KeyRound className="h-4 w-4" />} onClick={() => makeInvite(m)}>Invite code</Button>}
                    {m.user_id && <Button size="sm" variant="ghost" onClick={() => setRole.mutate({ member: m.id, role: 'treasurer', grant: !r.includes('treasurer') })}>{r.includes('treasurer') ? 'Remove treasurer' : 'Make treasurer'}</Button>}
                    {m.user_id && m.id !== me.id && <Button size="sm" variant="ghost" onClick={() => setRole.mutate({ member: m.id, role: 'super_admin', grant: !r.includes('super_admin') })}>{r.includes('super_admin') ? 'Remove admin' : 'Make admin'}</Button>}
                    <Button size="sm" variant="ghost" onClick={() => setEditM(m)}>Edit</Button>
                    {m.user_id && m.id !== me.id && <Button size="sm" variant="ghost" onClick={() => setUnlink(m)}>Unlink</Button>}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs muted">Roles can only be given to members who have joined. Treasurers verify payments, record expenses and settle; super admins also manage members, roles and tour settings.</p>
        </Card>
      )}

      {tab === 'notifications' && (
        <Card>
          <SectionTitle action={<div className="flex gap-2"><Button size="sm" variant="ghost" icon={<RefreshCw className="h-4 w-4" />} onClick={() => events.refetch()}>Refresh</Button><Button size="sm" onClick={testNotification}>Send test</Button></div>}>Notification log</SectionTitle>
          <p className="mb-3 text-sm muted">Each event is created only after its transaction commits and is delivered once per channel. Failed deliveries are retried automatically with back-off.</p>
          <ul className="divide-y hairline text-sm">
            {events.data?.map((e) => (
              <li key={e.id} className="py-2.5">
                <div className="flex items-center gap-2"><span className="flex-1 font-medium">{e.kind.replace(/_/g, ' ')}</span><StatusBadge status={e.status} /></div>
                <p className="text-xs muted">{fmtDateTime(e.created_at)} · attempts {e.attempts}{e.last_error ? ` · ${e.last_error}` : ''}</p>
                <p className="mt-1 flex flex-wrap gap-1">{e.notification_deliveries.map((d, i) => <Badge key={i} tone={d.status === 'sent' ? 'ok' : d.status === 'failed' ? 'bad' : 'muted'}>{d.channel}: {d.status}</Badge>)}</p>
              </li>
            ))}
            {!events.data?.length && <li className="py-6 text-center muted">No notifications yet.</li>}
          </ul>
        </Card>
      )}

      {tab === 'audit' && (
        <>
          <Card>
            <SectionTitle action={<Button size="sm" variant="secondary" icon={<ShieldCheck className="h-4 w-4" />} onClick={checkIntegrity}>Check ledger</Button>}>Ledger integrity</SectionTitle>
            {integrity ? (
              <p className={integrity.balanced ? 'pos' : 'neg'}>
                {integrity.balanced ? 'Balanced. ' : 'Problem found. '}Fund <Money paisa={integrity.fund_balance_paisa} /> = members <Money paisa={integrity.sum_member_balances_paisa} /> · unbalanced groups {integrity.unbalanced_groups} · allocation mismatches {integrity.allocation_mismatches}
              </p>
            ) : <p className="text-sm muted">Verifies that every transaction balances and that fund cash equals the sum of member balances.</p>}
          </Card>
          <Card>
            <SectionTitle>Restore from backup</SectionTitle>
            <p className="mb-3 text-sm muted">A backup is restored into a new, locked copy of the tour so the live books are never overwritten. Balances are checked against the backup before it is accepted.</p>
            <div className="flex flex-wrap gap-2"><Input type="file" accept="application/json" className="flex-1 py-2" aria-label="Backup file" onChange={(e) => setRestoreFile(e.target.files?.[0] ?? null)} /><Button disabled={!restoreFile} onClick={restore}>Restore copy</Button></div>
          </Card>
          <Card>
            <SectionTitle>Audit log</SectionTitle>
            <ul className="divide-y hairline text-sm">
              {audit.data?.map((a) => (
                <li key={a.id} className="py-2">
                  <p><span className="font-medium">{a.table_name}</span> · {a.action}{a.old_value?.status && a.new_value?.status && a.old_value.status !== a.new_value.status ? ` · ${a.old_value.status} → ${a.new_value.status}` : ''}</p>
                  <p className="text-xs muted">{fmtDateTime(a.created_at)} · by {members.data?.find((m) => m.user_id === a.actor_user)?.display_name ?? (a.actor_user ? 'a former member' : 'system')}{a.reason ? ` · “${a.reason}”` : ''}</p>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}

      <Sheet open={!!editM} onOpenChange={(o) => !o && setEditM(null)} title={editM?.id ? `Edit ${editM.display_name}` : 'Add member'}
        footer={<Button className="mb-1 w-full" loading={upsertMember.isPending} disabled={!editM?.display_name?.trim()} onClick={async () => { try { await upsertMember.mutateAsync(editM!); setEditM(null); } catch { /* toast */ } }}>Save</Button>}>
        {editM && (
          <div className="space-y-4">
            <Field label="Display name" htmlFor="mn"><Input id="mn" value={editM.display_name ?? ''} onChange={(e) => setEditM({ ...editM, display_name: e.target.value })} maxLength={40} /></Field>
            <Field label="Participation" htmlFor="mp" hint="Withdrawn members are left out of 'everyone' splits from now on; past records are unchanged.">
              <Select id="mp" value={editM.participation_status} onChange={(e) => setEditM({ ...editM, participation_status: e.target.value as Participation })}><option value="confirmed">Going</option><option value="tentative">Tentative</option><option value="withdrawn">Withdrawn</option></Select>
            </Field>
            <Field label="Avatar colour" htmlFor="mc"><Input id="mc" type="color" value={editM.avatar_color ?? '#14b8a6'} onChange={(e) => setEditM({ ...editM, avatar_color: e.target.value })} className="h-11 w-20 p-1" /></Field>
          </div>
        )}
      </Sheet>
      <Sheet open={!!invite} onOpenChange={(o) => !o && setInvite(null)} title={`Invite ${invite?.name}`} description="Shown once. Send it privately — it works one time and expires in 14 days.">
        {invite && (
          <div className="space-y-4 pb-2">
            <p className="rounded-2xl bg-[rgb(var(--surface-2))] py-5 text-center font-display text-3xl font-bold tracking-[0.15em]">{invite.code}</p>
            <Button variant="secondary" className="w-full" icon={<Copy className="h-4 w-4" />} onClick={() => navigator.clipboard.writeText(`Join ${tour.name}: ${inviteLink}\nInvite code: ${invite.code}`).then(() => toast.success('Copied'))}>Copy link and code</Button>
            <p className="text-sm muted">{invite.name} signs in with their email, then enters this code to claim their profile.</p>
          </div>
        )}
      </Sheet>
      <ConfirmDialog open={!!unlink} onOpenChange={(o) => !o && setUnlink(null)} title={`Unlink ${unlink?.display_name}'s account?`} confirmLabel="Unlink" danger requireReason loading={unlinkA.isPending}
        body="Their financial records stay. They lose access until they redeem a new invite code." onConfirm={async (reason) => { try { await unlinkA.mutateAsync({ id: unlink!.id, reason }); setUnlink(null); } catch { /* toast */ } }} />
    </div>
  );
}
