import { supabase } from './supabase';

/**
 * Ask the dispatcher Edge Function to deliver any committed notification events now.
 * Fire-and-forget: the scheduled job retries anything this misses, and the outbox
 * guarantees each event is delivered at most once per channel/target.
 */
export function kickNotifications() {
  supabase.functions.invoke('dispatch-notifications', { body: { trigger: 'client' } }).catch(() => {});
}
