/**
 * dispatch-notifications
 *
 * Delivers committed rows of public.notification_events (the transactional
 * outbox) to Telegram and Web Push. Safe to call any number of times:
 *  - events are claimed with FOR UPDATE SKIP LOCKED + a lease, so two workers
 *    never process the same event;
 *  - each (event, channel, target) has a unique delivery row, so a target that
 *    already received an event is skipped on retry;
 *  - transient failures back off exponentially (max 6 attempts).
 *
 * Callers: the app (any signed-in tour member, right after an action) and the
 * scheduler (pg_cron, header x-cron-secret) which also enqueues due reminders.
 *
 * Secrets (supabase secrets set …): TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID,
 * VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, CRON_SECRET.
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { render } from '../_shared/format.ts';
import { sendTelegram } from '../_shared/telegram.ts';
import { configurePush, sendPush } from '../_shared/webpush.ts';

const env = (k: string) => Deno.env.get(k) ?? '';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });

function timingSafeEqual(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  // --- who is calling? -------------------------------------------------------
  const isCron = timingSafeEqual(req.headers.get('x-cron-secret') ?? '', env('CRON_SECRET'));
  if (!isCron) {
    const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data, error } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null }, error: null };
    if (error || !data.user) return json({ error: 'Sign in required' }, 401);
    const { count } = await admin.from('tour_members').select('id', { count: 'exact', head: true }).eq('user_id', data.user.id);
    if (!count) return json({ error: 'Not a tour member' }, 403);
  }

  const stats = { claimed: 0, telegram_sent: 0, push_sent: 0, failed: 0, skipped: 0, reminders: 0 };
  if (isCron) {
    const { data } = await admin.rpc('run_scheduled_jobs');
    stats.reminders = data?.reminders_enqueued ?? 0;
  }

  const tgToken = env('TELEGRAM_BOT_TOKEN');
  const tgChat = env('TELEGRAM_CHAT_ID');
  const pushReady = !!(env('VAPID_PUBLIC_KEY') && env('VAPID_PRIVATE_KEY'));
  if (pushReady) configurePush(env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'), env('VAPID_SUBJECT') || 'mailto:admin@example.com');

  const { data: events, error: claimErr } = await admin.rpc('claim_notification_events', { p_limit: 20, p_lease_seconds: 120 });
  if (claimErr) return json({ error: claimErr.message }, 500);
  stats.claimed = events?.length ?? 0;

  for (const ev of events ?? []) {
    const msg = render(ev.kind, ev.payload);
    const errors: string[] = [];
    let retry = false;
    const { data: settings } = await admin.from('tour_settings').select('telegram_enabled, push_enabled').eq('tour_id', ev.tour_id).single();

    // ---- Telegram (one message to the group) --------------------------------
    if (settings?.telegram_enabled && tgToken && tgChat) {
      await admin.from('notification_deliveries').upsert({ event_id: ev.id, channel: 'telegram', target: tgChat }, { onConflict: 'event_id,channel,target', ignoreDuplicates: true });
      const { data: d } = await admin.from('notification_deliveries').select('id, status, attempts').eq('event_id', ev.id).eq('channel', 'telegram').eq('target', tgChat).single();
      if (d && d.status !== 'sent') {
        const r = await sendTelegram(tgToken, tgChat, msg.telegram);
        await admin.from('notification_deliveries').update({
          status: r.ok ? 'sent' : 'failed', attempts: (d.attempts ?? 0) + 1, response: r.detail, sent_at: r.ok ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
        }).eq('id', d.id);
        if (r.ok) stats.telegram_sent++; else { stats.failed++; errors.push(`telegram: ${r.detail}`); retry ||= r.retryable; }
      }
    } else stats.skipped++;

    // ---- Web Push (each subscribed device whose owner wants this kind) ------
    if (settings?.push_enabled && pushReady) {
      const { data: subs } = await admin.from('push_subscriptions')
        .select('id, endpoint, p256dh, auth, member_id, failure_count, tour_members!inner(notification_prefs)')
        .eq('tour_id', ev.tour_id).is('disabled_at', null);
      // deno-lint-ignore no-explicit-any
      const only: Set<string> | null = ev.kind === 'payment_reminder' ? new Set((ev.payload.members ?? []).map((m: any) => m.member_id)) : null;
      for (const s of subs ?? []) {
        // deno-lint-ignore no-explicit-any
        const prefs = (s as any).tour_members?.notification_prefs ?? {};
        if (prefs.push === false || prefs.kinds?.[msg.prefKey] === false) continue;
        if (only && !only.has(s.member_id)) continue;
        await admin.from('notification_deliveries').upsert({ event_id: ev.id, channel: 'push', target: s.id }, { onConflict: 'event_id,channel,target', ignoreDuplicates: true });
        const { data: d } = await admin.from('notification_deliveries').select('id, status, attempts').eq('event_id', ev.id).eq('channel', 'push').eq('target', s.id).single();
        if (!d || d.status === 'sent') continue;
        const r = await sendPush(s, { title: msg.title, body: msg.body, url: msg.url, tag: `${ev.kind}:${ev.id}`, kind: ev.kind });
        await admin.from('notification_deliveries').update({
          status: r.ok ? 'sent' : r.gone ? 'skipped' : 'failed', attempts: (d.attempts ?? 0) + 1, response: `${r.status} ${r.detail}`.slice(0, 300),
          sent_at: r.ok ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
        }).eq('id', d.id);
        if (r.ok) {
          stats.push_sent++;
          await admin.from('push_subscriptions').update({ last_success_at: new Date().toISOString(), failure_count: 0 }).eq('id', s.id);
        } else if (r.gone) {
          // Expired or unsubscribed device: clean it up.
          await admin.from('push_subscriptions').update({ disabled_at: new Date().toISOString() }).eq('id', s.id);
        } else {
          stats.failed++;
          errors.push(`push: ${r.status}`);
          retry ||= r.status === 0 || r.status === 429 || r.status >= 500;
          await admin.from('push_subscriptions').update({ failure_count: (s.failure_count ?? 0) + 1 }).eq('id', s.id);
        }
      }
    }

    await admin.rpc('finish_notification_event', { p_event: ev.id, p_ok: !retry, p_error: errors.length ? errors.join('; ').slice(0, 500) : null });
  }

  return json({ ok: true, ...stats });
});
