import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { kickNotifications } from '@/lib/notify';
import type {
  Allocation, Announcement, AuditLog, Booking, BudgetReport, BudgetRow, Category, ChecklistItem, ChecklistProgress, Disbursement, Expense,
  FeedPayment, ItineraryItem, LedgerEntry, Member, MemberFinancials, MemoryPost, MemoryReaction, NotificationEvent, Payment, PlanLine, Poll,
  PollResult, Receipt, Settlement, Summary,
} from '@/lib/types';

async function unwrap<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

export const keys = {
  summary: (t: string) => ['summary', t],
  figures: (t: string) => ['figures', t],
  members: (t: string) => ['members', t],
  roles: (t: string) => ['roles', t],
  categories: (t: string) => ['categories', t],
  expenses: (t: string) => ['expenses', t],
  allocations: (t: string) => ['allocations', t],
  feed: (t: string) => ['payment_feed', t],
  payments: (t: string) => ['payments', t],
  ledger: (t: string) => ['ledger', t],
  disbursements: (t: string) => ['disbursements', t],
  settlements: (t: string) => ['settlements', t],
  plan: (t: string) => ['plan', t],
  budgets: (t: string) => ['budgets', t],
  budgetReport: (t: string, s?: string) => ['budget_report', t, s ?? 'active'],
  bookings: (t: string) => ['bookings', t],
  receipts: (t: string) => ['receipts', t],
  itinerary: (t: string) => ['itinerary', t],
  checklist: (t: string) => ['checklist', t],
  progress: (t: string) => ['progress', t],
  polls: (t: string) => ['polls', t],
  pollResults: (p: string) => ['poll_results', p],
  announcements: (t: string) => ['announcements', t],
  reads: (t: string) => ['reads', t],
  memories: (t: string) => ['memories', t],
  reactions: (t: string) => ['reactions', t],
  audit: (t: string) => ['audit', t],
  events: (t: string) => ['events', t],
  targets: (t: string) => ['targets', t],
  tour: (t: string) => ['tour', t],
};

/** Every query that depends on money. Invalidated together on any ledger change. */
export const FINANCE_KEYS = ['summary', 'figures', 'expenses', 'allocations', 'payment_feed', 'payments', 'ledger', 'disbursements', 'settlements', 'plan', 'budget_report'];

export const useSummary = (t: string) => useQuery({ queryKey: keys.summary(t), queryFn: () => unwrap<Summary>(supabase.rpc('tour_financial_summary', { p_tour: t })) });
export const useFigures = (t: string) => useQuery({ queryKey: keys.figures(t), queryFn: () => unwrap<MemberFinancials[]>(supabase.rpc('member_financials', { p_tour: t })) });
export const useMembers = (t: string) => useQuery({ queryKey: keys.members(t), queryFn: () => unwrap<Member[]>(supabase.from('tour_members').select('*').eq('tour_id', t).order('sort_order')) });
export const useRoles = (t: string) => useQuery({ queryKey: keys.roles(t), queryFn: () => unwrap<{ member_id: string; role: string }[]>(supabase.from('member_roles').select('member_id, role').eq('tour_id', t)) });
export const useCategories = (t: string) => useQuery({ queryKey: keys.categories(t), staleTime: 5 * 60_000, queryFn: () => unwrap<Category[]>(supabase.from('expense_categories').select('*').eq('tour_id', t).order('sort_order')) });
export const useExpenses = (t: string) => useQuery({ queryKey: keys.expenses(t), queryFn: () => unwrap<Expense[]>(supabase.from('expenses').select('*').eq('tour_id', t).order('spent_at', { ascending: false }).limit(2000)) });
export const useAllocations = (t: string) => useQuery({
  queryKey: keys.allocations(t),
  queryFn: async () => (await unwrap<(Allocation & { expenses: unknown })[]>(
    supabase.from('expense_allocations').select('expense_id, member_id, share_paisa, basis_points, expenses!inner(tour_id)').eq('expenses.tour_id', t).limit(20000),
  )).map(({ expenses: _e, ...a }) => a as Allocation),
});
export const usePaymentFeed = (t: string) => useQuery({ queryKey: keys.feed(t), queryFn: () => unwrap<FeedPayment[]>(supabase.rpc('payment_feed', { p_tour: t })) });
/** Full rows: all payments for admins, own payments for members (RLS decides). */
export const usePayments = (t: string) => useQuery({ queryKey: keys.payments(t), queryFn: () => unwrap<Payment[]>(supabase.from('payments').select('*').eq('tour_id', t).order('paid_at', { ascending: false })) });
export const useLedger = (t: string) => useQuery({ queryKey: keys.ledger(t), queryFn: () => unwrap<LedgerEntry[]>(supabase.from('financial_ledger').select('*').eq('tour_id', t).order('id', { ascending: false }).limit(5000)) });
export const useDisbursements = (t: string) => useQuery({ queryKey: keys.disbursements(t), queryFn: () => unwrap<Disbursement[]>(supabase.from('disbursements').select('*').eq('tour_id', t).order('paid_at', { ascending: false })) });
export const useSettlements = (t: string) => useQuery({ queryKey: keys.settlements(t), queryFn: () => unwrap<Settlement[]>(supabase.from('settlements').select('*').eq('tour_id', t).order('paid_at', { ascending: false })) });
export const usePlan = (t: string) => useQuery({ queryKey: keys.plan(t), queryFn: () => unwrap<PlanLine[]>(supabase.rpc('settlement_plan', { p_tour: t })) });
export const useBudgets = (t: string) => useQuery({ queryKey: keys.budgets(t), queryFn: () => unwrap<BudgetRow[]>(supabase.from('budgets').select('*').eq('tour_id', t)) });
export const useBudgetReport = (t: string, scenario?: string) => useQuery({ queryKey: keys.budgetReport(t, scenario), queryFn: () => unwrap<BudgetReport[]>(supabase.rpc('budget_report', { p_tour: t, p_scenario: scenario ?? null })) });
export const useBookings = (t: string) => useQuery({ queryKey: keys.bookings(t), queryFn: () => unwrap<Booking[]>(supabase.from('bookings').select('*').eq('tour_id', t).order('starts_at', { nullsFirst: false })) });
export const useReceipts = (t: string) => useQuery({ queryKey: keys.receipts(t), queryFn: () => unwrap<Receipt[]>(supabase.from('receipts').select('*').eq('tour_id', t).order('created_at', { ascending: false })) });
export const useItinerary = (t: string) => useQuery({ queryKey: keys.itinerary(t), queryFn: () => unwrap<ItineraryItem[]>(supabase.from('itinerary_items').select('*').eq('tour_id', t).order('starts_at')) });
export const useChecklist = (t: string) => useQuery({ queryKey: keys.checklist(t), queryFn: () => unwrap<ChecklistItem[]>(supabase.from('checklist_items').select('*').eq('tour_id', t).order('sort_order')) });
export const useProgress = (t: string) => useQuery({
  queryKey: keys.progress(t),
  queryFn: async () => (await unwrap<(ChecklistProgress & { checklist_items: unknown })[]>(
    supabase.from('checklist_progress').select('item_id, member_id, checked_at, checklist_items!inner(tour_id)').eq('checklist_items.tour_id', t),
  )).map(({ checklist_items: _c, ...p }) => p as ChecklistProgress),
});
export const usePolls = (t: string) => useQuery({ queryKey: keys.polls(t), queryFn: () => unwrap<Poll[]>(supabase.from('polls').select('*').eq('tour_id', t).order('created_at', { ascending: false })) });
export const usePollResults = (p: string) => useQuery({ queryKey: keys.pollResults(p), queryFn: () => unwrap<PollResult[]>(supabase.rpc('poll_results', { p_poll: p })) });
export const useAnnouncements = (t: string) => useQuery({ queryKey: keys.announcements(t), queryFn: () => unwrap<Announcement[]>(supabase.from('announcements').select('*').eq('tour_id', t).order('is_pinned', { ascending: false }).order('created_at', { ascending: false })) });
export const useReads = (t: string) => useQuery({
  queryKey: keys.reads(t),
  queryFn: async () => (await unwrap<{ announcement_id: string; member_id: string; announcements: unknown }[]>(
    supabase.from('announcement_reads').select('announcement_id, member_id, announcements!inner(tour_id)').eq('announcements.tour_id', t),
  )).map(({ announcement_id, member_id }) => ({ announcement_id, member_id })),
});
export const useMemories = (t: string) => useQuery({ queryKey: keys.memories(t), queryFn: () => unwrap<MemoryPost[]>(supabase.from('memory_posts').select('*').eq('tour_id', t).order('created_at', { ascending: false }).limit(500)) });
export const useReactions = (t: string) => useQuery({
  queryKey: keys.reactions(t),
  queryFn: async () => (await unwrap<(MemoryReaction & { memory_posts: unknown })[]>(
    supabase.from('memory_reactions').select('post_id, member_id, emoji, memory_posts!inner(tour_id)').eq('memory_posts.tour_id', t),
  )).map(({ memory_posts: _m, ...r }) => r as MemoryReaction),
});
export const useAudit = (t: string, enabled: boolean) => useQuery({ enabled, queryKey: keys.audit(t), queryFn: () => unwrap<AuditLog[]>(supabase.from('audit_logs').select('*').eq('tour_id', t).order('id', { ascending: false }).limit(300)) });
export const useEvents = (t: string, enabled: boolean) => useQuery({ enabled, queryKey: keys.events(t), queryFn: () => unwrap<(NotificationEvent & { notification_deliveries: { channel: string; status: string; response: string | null }[] })[]>(supabase.from('notification_events').select('*, notification_deliveries(channel, status, response)').eq('tour_id', t).order('created_at', { ascending: false }).limit(100)) });
export const useTargets = (t: string) => useQuery({ queryKey: keys.targets(t), queryFn: () => unwrap<{ member_id: string; amount_paisa: number; note: string | null }[]>(supabase.from('contribution_targets').select('member_id, amount_paisa, note').eq('tour_id', t)) });

/**
 * Wraps an RPC/mutation: shows a toast on success/failure, refreshes the
 * affected queries and pokes the notification dispatcher. Nothing is shown as
 * done until the server has accepted it.
 */
export function useAction<TArgs, TResult = unknown>(
  fn: (args: TArgs) => PromiseLike<{ data: unknown; error: unknown }>,
  opts: { success?: string | ((r: TResult) => string); invalidate?: string[]; notify?: boolean } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: TArgs) => unwrap<TResult>(fn(args)),
    onSuccess: (r) => {
      const msg = typeof opts.success === 'function' ? opts.success(r) : opts.success;
      if (msg) toast.success(msg);
      const inv = opts.invalidate ?? FINANCE_KEYS;
      qc.invalidateQueries({ predicate: (q) => inv.includes(String(q.queryKey[0])) });
      if (opts.notify !== false) kickNotifications();
    },
    onError: (e) => {
      toast.error(errorMessage(e));
    },
  });
}
