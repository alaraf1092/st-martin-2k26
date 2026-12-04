-- =============================================================================
-- Run ONCE in the Supabase SQL editor after deploying the Edge Function.
-- Schedules the notification dispatcher every minute (retries, payment-deadline
-- reminders, expired push subscription cleanup). Replace the two placeholders.
-- Secrets are kept in Supabase Vault, not in this file or in git.
-- =============================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://YOUR-PROJECT-REF.supabase.co/functions/v1/dispatch-notifications', 'stm_dispatch_url');
select vault.create_secret('PASTE-THE-SAME-CRON_SECRET-YOU-SET-FOR-THE-FUNCTION', 'stm_cron_secret');

select cron.schedule('stm-dispatch-notifications', '* * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'stm_dispatch_url'),
    headers := jsonb_build_object('content-type', 'application/json',
                                  'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'stm_cron_secret')),
    body    := '{"trigger":"cron"}'::jsonb,
    timeout_milliseconds := 20000)
$$);

-- Keep pg_net's response log small (free tier).
select cron.schedule('stm-cleanup-net', '17 3 * * *', $$ delete from net._http_response where created < now() - interval '2 days' $$);

-- To stop:  select cron.unschedule('stm-dispatch-notifications');
