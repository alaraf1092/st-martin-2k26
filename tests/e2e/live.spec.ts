/**
 * LIVE backend test: real Supabase Auth, RLS, RPCs and Realtime across two
 * separate browser sessions. Skipped unless these env vars point at a STAGING
 * project (never production):
 *   E2E_LIVE_URL        deployed or preview app URL, e.g. http://127.0.0.1:4173/st-martin-2k26/ built with the staging keys
 *   E2E_SUPABASE_URL, E2E_SUPABASE_ANON_KEY
 *   E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD    a treasurer or super admin of the test tour
 *   E2E_MEMBER_EMAIL / E2E_MEMBER_PASSWORD  an ordinary member of the same tour
 * Create the two users with passwords in Supabase → Authentication → Users.
 */
import { expect, test, type Browser } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const env = process.env;
const ready = !!(env.E2E_LIVE_URL && env.E2E_SUPABASE_URL && env.E2E_SUPABASE_ANON_KEY && env.E2E_ADMIN_EMAIL && env.E2E_MEMBER_EMAIL);
test.skip(!ready, 'Live backend env not configured — see header comment');

async function session(email: string, password: string) {
  const sb = createClient(env.E2E_SUPABASE_URL!, env.E2E_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return { sb, session: data.session! };
}

async function openAs(browser: Browser, s: unknown) {
  const ctx = await browser.newContext();
  await ctx.addInitScript((v) => localStorage.setItem('stm-auth', v), JSON.stringify(s));
  const page = await ctx.newPage();
  await page.goto(env.E2E_LIVE_URL!);
  return page;
}

test('a confirmed payment appears on another member’s dashboard without reloading', async ({ browser }) => {
  test.setTimeout(90_000);
  const admin = await session(env.E2E_ADMIN_EMAIL!, env.E2E_ADMIN_PASSWORD!);
  const member = await session(env.E2E_MEMBER_EMAIL!, env.E2E_MEMBER_PASSWORD!);
  const { data: tours } = await member.sb.rpc('my_tours');
  const tour = tours[0];
  const pageB = await openAs(browser, member.session);
  const hero = pageB.getByRole('region', { name: 'Tour countdown and group fund' });
  await expect(hero).toBeVisible();
  await expect(pageB.getByText('Live', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  const { data: before } = await member.sb.rpc('tour_financial_summary', { p_tour: tour.tour_id });

  // Admin (separate session) records and confirms ৳1.23 for the member.
  const { error } = await admin.sb.rpc('submit_payment', {
    p_tour: tour.tour_id, p_member: tour.member_id, p_amount_paisa: 123, p_method: 'cash', p_notes: 'e2e realtime check',
    p_idempotency_key: crypto.randomUUID(), p_confirm: true,
  });
  expect(error).toBeNull();
  const expected = before.available_fund_paisa + 123;
  const shown = `৳${Math.trunc(expected / 100).toLocaleString('en-US')}.${String(expected % 100).padStart(2, '0')}`;
  await expect(hero.getByText(shown)).toBeVisible({ timeout: 15_000 }); // no reload

  // Clean up with an auditable reversal.
  const { data: pays } = await admin.sb.from('payments').select('id').eq('notes', 'e2e realtime check').eq('status', 'confirmed');
  for (const p of pays ?? []) await admin.sb.rpc('reverse_payment', { p_payment: p.id, p_reason: 'E2E test cleanup' });
});

test('a member cannot confirm payments or read another member’s proof (live RLS)', async () => {
  const member = await session(env.E2E_MEMBER_EMAIL!, env.E2E_MEMBER_PASSWORD!);
  const { data: tours } = await member.sb.rpc('my_tours');
  const { data: feed } = await member.sb.rpc('payment_feed', { p_tour: tours[0].tour_id });
  const other = (feed ?? []).find((p: { member_id: string }) => p.member_id !== tours[0].member_id);
  if (other) {
    const { error } = await member.sb.rpc('verify_payment', { p_payment: other.id, p_action: 'confirm' });
    expect(error?.message).toMatch(/permission|already/i);
    const { data } = await member.sb.from('payments').select('*').eq('id', other.id);
    expect(data).toEqual([]);
  }
});
