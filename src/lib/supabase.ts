import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** True when the build was configured with a Supabase project. */
export const isConfigured = Boolean(url && anonKey);

// The anon/publishable key is designed to be public; every table is protected by RLS.
// Never put the service-role key in VITE_* variables.
export const supabase: SupabaseClient = createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing-anon-key', {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'stm-auth' },
  realtime: { params: { eventsPerSecond: 20 } },
});
