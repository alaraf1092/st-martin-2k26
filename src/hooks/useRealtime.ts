import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { FINANCE_KEYS } from './data';

export type LiveStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

// table -> query-key prefixes to refresh when it changes
const TABLE_KEYS: Record<string, string[]> = {
  financial_ledger: FINANCE_KEYS,
  payments: ['payments', 'payment_feed', 'summary', 'figures'],
  expenses: ['expenses', 'allocations', 'summary', 'budget_report'],
  disbursements: ['disbursements'],
  settlements: ['settlements', 'plan'],
  budgets: ['budgets', 'budget_report', 'summary'],
  contribution_targets: ['targets', 'figures', 'summary'],
  tours: ['tour', 'summary', 'budget_report', 'my_tours'],
  tour_settings: ['tour'],
  tour_members: ['members', 'figures', 'my_tours'],
  member_roles: ['roles', 'my_tours'],
  bookings: ['bookings'],
  receipts: ['receipts'],
  itinerary_items: ['itinerary'],
  checklist_items: ['checklist'],
  checklist_progress: ['progress'],
  polls: ['polls'],
  poll_votes: ['poll_results'],
  announcements: ['announcements'],
  announcement_reads: ['reads'],
  memory_posts: ['memories'],
  memory_reactions: ['reactions'],
};
const UNFILTERED = new Set(['checklist_progress', 'poll_votes', 'announcement_reads', 'memory_reactions']);

/**
 * One Realtime channel per tour. Any committed change refreshes the affected
 * queries (RLS still decides what each user may read). On reconnect we refetch
 * everything, so events missed while offline are never lost.
 */
export function useRealtime(tourId: string | null): LiveStatus {
  const qc = useQueryClient();
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const retry = useRef(0);
  const wasLive = useRef(false);

  useEffect(() => {
    if (!tourId) return;
    let channel: RealtimeChannel | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const pending = new Set<string>();
    let flush: ReturnType<typeof setTimeout> | undefined;

    const invalidate = (prefixes: string[]) => {
      prefixes.forEach((p) => pending.add(p));
      clearTimeout(flush);
      flush = setTimeout(() => {
        const set = new Set(pending);
        pending.clear();
        qc.invalidateQueries({ predicate: (q) => set.has(String(q.queryKey[0])) });
      }, 120); // coalesce bursts (one expense = several ledger rows)
    };

    const connect = () => {
      if (disposed) return;
      const ch = supabase.channel(`tour:${tourId}:${Date.now()}`);
      channel = ch;
      for (const [table, prefixes] of Object.entries(TABLE_KEYS)) {
        const filter = UNFILTERED.has(table) ? undefined : table === 'tours' ? `id=eq.${tourId}` : `tour_id=eq.${tourId}`;
        ch.on('postgres_changes', { event: '*', schema: 'public', table, ...(filter ? { filter } : {}) }, () => invalidate(prefixes));
      }
      ch.subscribe((s) => {
        // Ignore callbacks from channels we already replaced or removed. Removing a
        // channel itself emits CLOSED, so without this guard we would recurse forever.
        if (disposed || channel !== ch) return;
        if (s === 'SUBSCRIBED') {
          if (wasLive.current || retry.current > 0) qc.invalidateQueries(); // catch up on anything missed
          wasLive.current = true;
          retry.current = 0;
          setStatus('live');
        } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') {
          channel = null;
          setStatus(navigator.onLine ? 'reconnecting' : 'offline');
          void supabase.removeChannel(ch);
          const delay = Math.min(30_000, 1000 * 2 ** retry.current++);
          clearTimeout(timer);
          timer = setTimeout(connect, delay);
        }
      });
    };
    connect();

    const onOnline = () => {
      retry.current = 0;
      if (!channel) { clearTimeout(timer); connect(); }
      qc.invalidateQueries();
    };
    const onOffline = () => setStatus('offline');
    const onVisible = () => { if (document.visibilityState === 'visible') qc.invalidateQueries({ predicate: (q) => FINANCE_KEYS.includes(String(q.queryKey[0])) }); };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(flush);
      if (channel) void supabase.removeChannel(channel);
      channel = null;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [tourId, qc]);

  return status;
}
