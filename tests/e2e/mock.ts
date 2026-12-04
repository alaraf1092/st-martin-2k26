import type { Page, Route } from '@playwright/test';

export const TOUR = '11111111-1111-4111-8111-111111111111';
const NAMES = ['Al', 'Nusrat', 'Dhrubo', 'Pushpita', 'Joy', 'Samiha', 'Sumaiya', 'Dia'];
const COLORS = ['#14b8a6', '#0ea5e9', '#f59e0b', '#ec4899', '#22c55e', '#8b5cf6', '#f97316', '#06b6d4'];
export const MID = (i: number) => `00000000-0000-4000-8000-00000000000${i}`;
export const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

export const members = NAMES.map((n, i) => ({
  id: MID(i), tour_id: TOUR, user_id: i === 0 ? USER : `u${i}`, display_name: n, initials: n.slice(0, 2).toUpperCase(), avatar_color: COLORS[i],
  avatar_path: null, bio: null, participation_status: 'confirmed', sort_order: i,
  notification_prefs: { telegram: true, push: true, kinds: {} },
}));

// Demo numbers for UI tests only — never seeded into a live database.
export const figures = members.map((m, i) => ({
  member_id: m.id, display_name: m.display_name, initials: m.initials, avatar_color: m.avatar_color, avatar_path: null, sort_order: i,
  participation_status: 'confirmed', is_linked: true, target_paisa: 500000, contributed_paisa: i < 5 ? 500000 : 200000, pending_paisa: i === 6 ? 100000 : 0,
  outstanding_paisa: i < 5 ? 0 : 300000, fronted_paisa: i === 4 ? 240000 : 0, share_paisa: 230000, reimbursed_paisa: 0, refunded_paisa: 0,
  unreimbursed_paisa: i === 4 ? 240000 : 0, settlement_net_paisa: 0, balance_paisa: (i < 5 ? 500000 : 200000) + (i === 4 ? 240000 : 0) - 230000,
}));

export const summary = {
  status: 'planning', scenario: 'standard', member_count: 8, total_budget_paisa: 4000000, emergency_reserve_paisa: 300000, default_contribution_paisa: 500000,
  suggested_contribution_paisa: 500000, expected_collection_paisa: 4000000, confirmed_collection_paisa: 3100000, pending_verification_paisa: 100000,
  pending_verification_members: 1, outstanding_payments_paisa: 900000, confirmed_expenses_paisa: 1840000, fund_expenses_paisa: 1600000,
  member_funded_expenses_paisa: 240000, available_fund_paisa: 1500000, reimbursements_paid_paisa: 0, refunds_paid_paisa: 0, settlements_into_fund_paisa: 0,
  upcoming_expenses_paisa: 0, committed_unpaid_paisa: 500000, pending_claims_paisa: 0, pending_claims_count: 0, remaining_projected_budget_paisa: 1660000,
  average_cost_per_person_paisa: 230000, budget_utilization_bp: 4600, ledger_entries: 40, generated_at: new Date().toISOString(),
};

const cats = [
  { id: 'c-food', tour_id: TOUR, parent_id: null, name: 'Food and Drinks', budget_group: 'food', icon: null, is_recurring: true, is_active: true, sort_order: 2 },
  { id: 'c-acc', tour_id: TOUR, parent_id: null, name: 'Accommodation', budget_group: 'accommodation', icon: null, is_recurring: false, is_active: true, sort_order: 1 },
  { id: 'c-sea', tour_id: TOUR, parent_id: 'c-food', name: 'Seafood', budget_group: 'food', icon: null, is_recurring: false, is_active: true, sort_order: 0 },
];
const expenses = [
  { id: 'e1', tour_id: TOUR, title: 'Hotel booking', category_id: 'c-acc', subcategory_id: null, amount_paisa: 1600000, spent_at: '2026-12-01T08:00:00Z', payment_source: 'group_fund', paid_by_member_id: null, split_method: 'equal_all', status: 'approved', vendor: 'Blue Marine', split_spec: {}, created_at: '2026-12-01T08:00:00Z' },
  { id: 'e2', tour_id: TOUR, title: 'Seafood dinner', category_id: 'c-food', subcategory_id: 'c-sea', amount_paisa: 240000, spent_at: '2026-12-02T14:00:00Z', payment_source: 'member', paid_by_member_id: MID(4), split_method: 'equal_all', status: 'approved', vendor: null, split_spec: {}, created_at: '2026-12-02T14:00:00Z' },
];

export interface Mock { calls: { path: string; body: any }[] }

export async function mockSupabase(page: Page, opts: { signedIn?: boolean; role?: 'super_admin' | 'member' } = {}): Promise<Mock> {
  const mock: Mock = { calls: [] };
  const signedIn = opts.signedIn ?? true;
  if (signedIn) {
    await page.addInitScript(([user]) => {
      const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
      localStorage.setItem('stm-auth', JSON.stringify({ access_token: 'e2e.jwt.token', refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp,
        user: { id: user, aud: 'authenticated', role: 'authenticated', email: 'al@example.test', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } }));
    }, [USER]);
  }
  await page.route('http://127.0.0.1:54321/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/rest/v1/', '');
    const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const body = req.postDataJSON?.() ?? null;
    mock.calls.push({ path, body });
    const reply = (data: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (url.pathname.startsWith('/functions/')) return reply({ ok: true });
    if (url.pathname.startsWith('/auth/')) return reply({ error: 'not available in e2e' }, 400);
    switch (path) {
      case 'rpc/my_tours': return reply([{ tour_id: TOUR, tour_name: "ST. MARTIN '26", tour_slug: 'st-martin-26', member_id: MID(0), display_name: 'Al', roles: opts.role === 'member' ? [] : ['super_admin'] }]);
      case 'tours': return reply({ id: TOUR, name: "ST. MARTIN '26", slug: 'st-martin-26', tagline: '8 Friends. One Island. Endless Memories.', destination: "Saint Martin's Island, Bangladesh",
        timezone: 'Asia/Dhaka', departure_at: new Date(Date.now() + 9 * 86400e3).toISOString(), return_at: new Date(Date.now() + 12 * 86400e3).toISOString(), status: 'planning',
        default_contribution_paisa: 500000, contribution_due_at: null, active_scenario: 'standard', is_demo: true, finalized_at: null });
      case 'tour_settings': return reply({ tour_id: TOUR, telegram_enabled: true, push_enabled: true, budget_alert_thresholds: [80, 90, 100], reminder_days_before_due: [7, 3, 1],
        allow_member_expense_claims: true, allow_member_polls: true, memory_wall_enabled: true, memory_max_upload_kb: 600, hero_image_url: null, meeting_point: null, emergency_info: null });
      case 'tour_members': return reply(single ? members[0] : members);
      case 'rpc/tour_financial_summary': return reply(summary);
      case 'rpc/member_financials': return reply(figures);
      case 'expense_categories': return reply(cats);
      case 'expenses': return reply(expenses);
      case 'rpc/payment_feed': return reply([{ id: 'p1', member_id: MID(3), amount_paisa: 200000, method: 'bkash', status: 'confirmed', paid_at: '2026-12-03T10:00:00Z', verified_at: '2026-12-03T11:00:00Z', created_at: '2026-12-03T10:00:00Z' }]);
      case 'rpc/budget_report': return reply(['transportation', 'ship', 'accommodation', 'food', 'activities', 'shopping', 'emergency', 'miscellaneous'].map((g) => ({
        budget_group: g, estimated_paisa: 500000, actual_paisa: g === 'accommodation' ? 1600000 : g === 'food' ? 240000 : 0, committed_paisa: 0, upcoming_paisa: 0,
        remaining_paisa: g === 'accommodation' ? 0 : 500000 - (g === 'food' ? 240000 : 0), over_budget_paisa: g === 'accommodation' ? 1100000 : 0, utilization_bp: g === 'accommodation' ? 32000 : g === 'food' ? 4800 : 0 })));
      case 'rpc/settlement_plan': return reply([{ from_member_id: null, from_name: 'Group fund', to_member_id: MID(4), to_name: 'Joy', amount_paisa: 510000 }]);
      case 'rpc/preview_split': return reply([]);
      case 'rpc/submit_payment':
        return reply({ id: 'new-pay', tour_id: TOUR, member_id: body.p_member, amount_paisa: body.p_amount_paisa, method: body.p_method, status: body.p_confirm ? 'confirmed' : 'pending', transaction_ref: body.p_transaction_ref, paid_at: new Date().toISOString() });
      case 'rpc/create_expense':
        return reply({ id: 'new-exp', tour_id: TOUR, title: body.p_payload.title, amount_paisa: body.p_payload.amount_paisa, status: 'approved' });
      default:
        return reply(single ? null : []);
    }
  });
  // No realtime server in e2e: fail the socket fast.
  await page.routeWebSocket?.(/realtime/, (ws) => ws.close());
  return mock;
}
