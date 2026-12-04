/**
 * Integration tests that run the REAL Supabase migrations on PostgreSQL 16
 * (with a small stub for auth/storage). Run: npm run test:db
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computeAllocations } from '../../src/lib/split';
import { planSettlement } from '../../src/lib/settlement';
import {
  admin, as, balances, category, createFixture, expectFail, expense, Fixture, NAMES, pay, pool, summary, uuid,
} from './helpers';

afterAll(async () => {
  await pool.end();
});

describe('seed & onboarding', () => {
  it('seeds the ST. MARTIN \'26 tour with exactly the eight named members and no money', async () => {
    const rows = await admin(
      `select m.display_name, m.initials, m.user_id from public.tour_members m join public.tours t on t.id = m.tour_id
       where t.slug = 'st-martin-26' order by m.sort_order`,
    );
    expect(rows.map((r) => r.display_name)).toEqual(NAMES);
    expect(rows.every((r) => r.user_id === null)).toBe(true);
    const [{ n }] = await admin(
      `select (select count(*) from public.payments) + (select count(*) from public.financial_ledger l join public.tours t on t.id = l.tour_id where t.slug = 'st-martin-26') as n`,
    );
    expect(Number(n)).toBe(0);
    const [{ cats }] = await admin(
      `select count(*) as cats from public.expense_categories c join public.tours t on t.id = c.tour_id where t.slug = 'st-martin-26' and parent_id is null`,
    );
    expect(Number(cats)).toBe(6);
  });

  it('invite codes are single-use, hashed, and cannot claim a linked member', async () => {
    const f = await createFixture();
    const [{ code }] = await as(f.users.Al, `select public.create_invite($1) as code`, [f.members.Al]).catch(() => [{ code: null }]);
    expect(code).toBeNull(); // Al is already linked -> create_invite fails
    const [{ n }] = await admin(`select count(*) as n from public.tour_invites where code_hash ~ '^[0-9a-f]{64}$' and tour_id = $1`, [f.tour]);
    expect(Number(n)).toBe(7);
    const [u] = await admin(`insert into auth.users (email) values ($1) returning id`, [`x.${uuid()}@example.test`]);
    await admin(`update public.tour_members set user_id = null where id = $1`, [f.members.Dia]);
    const [{ code: c2 }] = await as(f.users.Al, `select public.create_invite($1) as code`, [f.members.Dia]);
    await as(u.id, `select public.redeem_invite($1)`, [c2.toLowerCase()]); // case/format tolerant
    await expectFail(as(f.users.Dia, `select public.redeem_invite($1)`, [c2]), 'invalid_invite');
  });

  it('bootstrap function is not callable by authenticated users', async () => {
    const f = await createFixture();
    await expectFail(as(f.users.Nusrat, `select app.bootstrap_super_admin('x','y','z')`), 'permission denied');
  });
});

describe('access control', () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await createFixture();
  });

  it('anonymous visitors cannot read anything', async () => {
    await expectFail(as('anon', `select * from public.tours`), 'permission denied');
    await expectFail(as('anon', `select public.tour_financial_summary($1)`, [f.tour]), 'permission denied');
  });

  it('a signed-in outsider sees no tour data and cannot call tour RPCs', async () => {
    const [u] = await admin(`insert into auth.users (email) values ($1) returning id`, [`outsider.${uuid()}@example.test`]);
    expect(await as(u.id, `select * from public.tours where id = $1`, [f.tour])).toHaveLength(0);
    expect(await as(u.id, `select * from public.financial_ledger where tour_id = $1`, [f.tour])).toHaveLength(0);
    await expectFail(as(u.id, `select public.tour_financial_summary($1)`, [f.tour]), 'forbidden');
    await expectFail(as(u.id, `select public.submit_payment($1,$2,100,'cash')`, [f.tour, f.members.Al]), 'forbidden');
  });

  it('members cannot write financial tables directly', async () => {
    await expectFail(
      as(f.users.Al, `insert into public.financial_ledger (tour_id, entry_group, entry_type, account, amount_paisa, source_table, source_id)
                      values ($1, gen_random_uuid(), 'contribution', 'fund', 100, 'x', gen_random_uuid())`, [f.tour]),
      'permission denied',
    );
    await expectFail(as(f.users.Al, `update public.payments set amount_paisa = 1`), 'permission denied');
    await expectFail(as(f.users.Al, `insert into public.member_roles values ($1, $2, 'treasurer')`, [f.tour, f.members.Dia]), 'permission denied');
  });

  it('only finance admins verify payments; members only submit their own', async () => {
    await expectFail(pay(f, 'Nusrat', 500, { confirm: false }).then(() =>
      as(f.users.Nusrat, `select public.submit_payment($1,$2,100,'cash')`, [f.tour, f.members.Dhrubo])), 'forbidden');
    const p = await pay(f, 'Samiha', 100);
    await expectFail(as(f.users.Samiha, `select public.verify_payment($1,'confirm')`, [p.id]), 'forbidden');
    await expectFail(as(f.users.Samiha, `select public.submit_payment($1,$2,100,'cash',null,null,null,null,null,true)`, [f.tour, f.members.Samiha]), 'forbidden');
    const [c] = await as(f.users.Joy, `select * from public.verify_payment($1,'confirm')`, [p.id]);
    expect(c.status).toBe('confirmed');
  });

  it('only super admins manage roles; the last super admin cannot be removed', async () => {
    await expectFail(as(f.users.Joy, `select public.set_member_role($1,'treasurer',true)`, [f.members.Dia]), 'forbidden');
    await expectFail(as(f.users.Al, `select public.set_member_role($1,'super_admin',false)`, [f.members.Al]), 'last_admin');
  });

  it('payment rows (references, proofs) are private; the sanitised feed is shared', async () => {
    await pay(f, 'Pushpita', 200, { ref: 'PP-REF-1', method: 'bkash' });
    const seen = await as(f.users.Dia, `select * from public.payments where tour_id = $1`, [f.tour]);
    expect(seen).toHaveLength(0);
    const own = await as(f.users.Pushpita, `select * from public.payments where tour_id = $1`, [f.tour]);
    expect(own.map((r) => r.transaction_ref)).toContain('PP-REF-1');
    const feed = await as(f.users.Dia, `select * from public.payment_feed($1)`, [f.tour]);
    expect(feed.length).toBeGreaterThanOrEqual(2);
    expect(Object.keys(feed[0])).not.toContain('transaction_ref');
  });

  it('storage: payment proofs are readable only by the payer and admins', async () => {
    await admin(`insert into storage.objects (bucket_id, name) values ('payment-proofs', $1)`, [`${f.tour}/${f.members.Nusrat}/proof.jpg`]);
    const q = `select name from storage.objects where bucket_id = 'payment-proofs' and name like $1`;
    expect(await as(f.users.Nusrat, q, [`${f.tour}/%`])).toHaveLength(1);
    expect(await as(f.users.Joy, q, [`${f.tour}/%`])).toHaveLength(1);
    expect(await as(f.users.Dia, q, [`${f.tour}/%`])).toHaveLength(0);
    await expectFail(
      as(f.users.Dia, `insert into storage.objects (bucket_id, name) values ('payment-proofs', $1)`, [`${f.tour}/${f.members.Nusrat}/fake.jpg`]),
      'row-level security',
    );
    await as(f.users.Dia, `insert into storage.objects (bucket_id, name) values ('payment-proofs', $1)`, [`${f.tour}/${f.members.Dia}/mine.jpg`]);
  });
});

describe('payments', () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await createFixture();
    await admin(`update public.tours set default_contribution_paisa = 500000 where id = $1`, [f.tour]);
  });

  it('supports partial payments with pending verification, outstanding and fund updates', async () => {
    const p1 = await pay(f, 'Pushpita', 2000, { ref: 'BK1', method: 'bkash' });
    const p2 = await pay(f, 'Pushpita', 1500, { ref: 'BK2', method: 'bkash' });
    let s = await summary(f);
    expect(s.pending_verification_paisa).toBe(350000);
    expect(s.confirmed_collection_paisa).toBe(0);
    await as(f.users.Joy, `select public.verify_payment($1,'confirm')`, [p1.id]);
    await as(f.users.Al, `select public.verify_payment($1,'confirm')`, [p2.id]);
    s = await summary(f);
    expect(s.confirmed_collection_paisa).toBe(350000);
    expect(s.available_fund_paisa).toBe(350000);
    expect(s.pending_verification_paisa).toBe(0);
    expect(s.expected_collection_paisa).toBe(8 * 500000);
    expect(s.outstanding_payments_paisa).toBe(8 * 500000 - 350000);
    const [fig] = await as(f.users.Pushpita, `select * from public.member_financials($1) where display_name = 'Pushpita'`, [f.tour]);
    expect(fig.outstanding_paisa).toBe(150000);
    expect(fig.contributed_paisa).toBe(350000);
  });

  it('rejects a duplicate transaction reference but replays an idempotent retry', async () => {
    await expectFail(pay(f, 'Dia', 100, { ref: 'bk1', method: 'bkash' }), 'duplicate_payment'); // case-insensitive
    const key = uuid();
    const call = () => as(f.users.Dia, `select * from public.submit_payment($1,$2,10000,'nagad',now(),'NG-77',null,null,$3)`, [f.tour, f.members.Dia, key]);
    const [a] = await call();
    const [b] = await call();
    expect(a.id).toBe(b.id);
    // A rejected payment frees its reference for a corrected resubmission.
    await as(f.users.Joy, `select public.verify_payment($1,'reject','Wrong amount')`, [a.id]);
    await pay(f, 'Dia', 100, { ref: 'NG-77', method: 'nagad' });
  });

  it('requires a transaction reference for mobile banking and a reason for rejection', async () => {
    await expectFail(as(f.users.Dia, `select public.submit_payment($1,$2,100,'bkash')`, [f.tour, f.members.Dia]), 'reference_required');
    const p = await pay(f, 'Dia', 50);
    await expectFail(as(f.users.Joy, `select public.verify_payment($1,'reject','')`, [p.id]), 'reason_required');
  });

  it('handles overpayments (balance above target) and reversal with full audit trail', async () => {
    const p = await pay(f, 'Al', 6000, { confirm: true });
    let [fig] = await as(f.users.Al, `select * from public.member_financials($1) where display_name = 'Al'`, [f.tour]);
    expect(fig.outstanding_paisa).toBe(0);
    expect(fig.balance_paisa).toBe(600000);
    await expectFail(as(f.users.Joy, `select public.reverse_payment($1, '')`, [p.id]), 'reason_required');
    await as(f.users.Joy, `select public.reverse_payment($1, 'Cash was counted twice')`, [p.id]);
    [fig] = await as(f.users.Al, `select * from public.member_financials($1) where display_name = 'Al'`, [f.tour]);
    expect(fig.balance_paisa).toBe(0);
    await expectFail(as(f.users.Joy, `select public.reverse_payment($1, 'again')`, [p.id]), 'invalid_state');
    const audit = await as(f.users.Al, `select * from public.audit_logs where table_name = 'payments' and record_id = $1 order by id`, [p.id]);
    const rev = audit.find((a) => a.new_value?.status === 'reversed');
    expect(rev.old_value.status).toBe('confirmed');
    expect(rev.reason).toBe('Cash was counted twice');
    expect(rev.actor_user).toBe(f.users.Joy);
    expect(rev.entry_group).toBeTruthy();
    const ledger = await admin(`select amount_paisa, is_reversal from public.financial_ledger where source_id = $1`, [p.id]);
    expect(ledger).toHaveLength(4);
    expect(ledger.reduce((s, r) => s + r.amount_paisa, 0)).toBe(0);
  });

  it('confirmed records are immutable even for the database owner', async () => {
    await expectFail(admin(`update public.financial_ledger set amount_paisa = 1 where tour_id = $1`, [f.tour]), 'append-only');
    await expectFail(admin(`delete from public.financial_ledger where tour_id = $1`, [f.tour]), 'append-only');
    await expectFail(admin(`update public.payments set amount_paisa = 1 where tour_id = $1 and status = 'confirmed'`, [f.tour]), 'cannot be changed');
    await expectFail(admin(`delete from public.payments where tour_id = $1 and status = 'confirmed'`, [f.tour]), 'cannot be deleted');
  });

  it('enqueues exactly one notification per confirmed payment, after commit only', async () => {
    const p = await pay(f, 'Samiha', 1000);
    expect(await admin(`select * from public.notification_events where event_key = $1`, ['payment_confirmed:' + p.id])).toHaveLength(0);
    // A failing transaction must not leave an event behind.
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query('set local role authenticated');
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [f.users.Joy]);
      await c.query(`select public.verify_payment($1,'confirm')`, [p.id]);
      await c.query('rollback');
    } finally {
      c.release();
    }
    expect(await admin(`select * from public.notification_events where event_key = $1`, ['payment_confirmed:' + p.id])).toHaveLength(0);
    await as(f.users.Joy, `select public.verify_payment($1,'confirm')`, [p.id]);
    await expectFail(as(f.users.Joy, `select public.verify_payment($1,'confirm')`, [p.id]), 'invalid_state');
    const ev = await admin(`select * from public.notification_events where event_key = $1`, ['payment_confirmed:' + p.id]);
    expect(ev).toHaveLength(1);
    expect(ev[0].payload.member).toBe('Samiha');
    expect(ev[0].payload.amount_paisa).toBe(100000);
    expect(ev[0].payload.available_fund_paisa).toBeGreaterThan(0);
  });
});

describe('expenses & splitting', () => {
  let f: Fixture;
  let food: string;
  let activities: string;
  beforeAll(async () => {
    f = await createFixture();
    food = await category(f);
    activities = await category(f, 'Activities and Sightseeing');
    for (const n of NAMES) await pay(f, n, 5000, { confirm: true }); // fund ৳40,000
  });

  it('equal split among all eight; paisa remainders go to the first members and sum exactly', async () => {
    const before = await balances(f);
    const e = await expense(f, 'Joy', { title: 'Breakfast', category_id: food, amount_paisa: 100003, payment_source: 'group_fund', split_method: 'equal_all' });
    expect(e.status).toBe('approved');
    const alloc = await admin(`select a.share_paisa, m.display_name from public.expense_allocations a join public.tour_members m on m.id = a.member_id where expense_id = $1 order by m.sort_order`, [e.id]);
    expect(alloc.map((a) => a.share_paisa)).toEqual([12501, 12501, 12501, 12500, 12500, 12500, 12500, 12500]);
    const after = await balances(f);
    expect(before.Al - after.Al).toBe(12501);
    expect((await summary(f)).available_fund_paisa).toBe(4000000 - 100003);
  });

  it("Joy pays ৳2,400 personally for a meal shared by all eight: each owes ৳300, Joy is owed ৳2,100", async () => {
    const before = await balances(f);
    const fundBefore = (await summary(f)).available_fund_paisa;
    await expense(f, 'Joy', {
      title: 'Seafood dinner', category_id: food, amount_paisa: 240000, payment_source: 'member',
      paid_by_member_id: f.members.Joy, split_method: 'equal_all',
    });
    const after = await balances(f);
    expect(after.Joy - before.Joy).toBe(240000 - 30000);
    for (const n of NAMES.filter((x) => x !== 'Joy')) expect(after[n] - before[n]).toBe(-30000);
    expect((await summary(f)).available_fund_paisa).toBe(fundBefore); // fund untouched
    const [j] = await as(f.users.Joy, `select * from public.member_financials($1) where display_name = 'Joy'`, [f.tour]);
    expect(j.unreimbursed_paisa).toBe(240000);
  });

  it('only Al, Dhrubo, Joy and Dia are charged ৳500 each for a ৳2,000 activity', async () => {
    const before = await balances(f);
    await expense(f, 'Al', {
      title: 'Chera Dwip boat', category_id: activities, amount_paisa: 200000, payment_source: 'group_fund',
      split_method: 'equal_selected', participants: [f.members.Al, f.members.Dhrubo, f.members.Joy, f.members.Dia],
    });
    const after = await balances(f);
    for (const n of NAMES) expect(before[n] - after[n]).toBe(['Al', 'Dhrubo', 'Joy', 'Dia'].includes(n) ? 50000 : 0);
  });

  it('percentage split uses largest-remainder rounding identical to the client mirror', async () => {
    const percent = [
      { member_id: f.members.Al, basis_points: 3333 },
      { member_id: f.members.Nusrat, basis_points: 3333 },
      { member_id: f.members.Dhrubo, basis_points: 3334 },
    ];
    const e = await expense(f, 'Joy', { title: 'Snacks', category_id: food, amount_paisa: 100001, payment_source: 'group_fund', split_method: 'percentage', percent });
    const rows = await admin(`select member_id, share_paisa from public.expense_allocations where expense_id = $1`, [e.id]);
    const sql = Object.fromEntries(rows.map((r) => [r.member_id, r.share_paisa]));
    const members = await admin(`select id, sort_order from public.tour_members where tour_id = $1`, [f.tour]);
    const ts = computeAllocations({
      amount: 100001, method: 'percentage', members: members.map((m) => ({ id: m.id, sortOrder: m.sort_order })),
      percent: percent.map((p) => ({ memberId: p.member_id, basisPoints: p.basis_points })),
    });
    expect(Object.fromEntries(ts.map((a) => [a.memberId, a.share]))).toEqual(sql);
    expect(Object.values(sql).reduce((a: number, b: any) => a + b, 0)).toBe(100001);
  });

  it('server and client split engines agree on randomised equal/selected splits', async () => {
    const members = await admin(`select id, sort_order from public.tour_members where tour_id = $1`, [f.tour]);
    for (let i = 0; i < 25; i++) {
      const amount = 1 + Math.floor(Math.random() * 5_000_000);
      const pick = members.filter(() => Math.random() > 0.4).map((m) => m.id);
      const participants = pick.length ? pick : [members[0].id];
      const sqlRows = await as(f.users.Dia, `select * from public.preview_split($1,$2,'equal_selected',null,$3::uuid[])`, [f.tour, amount, participants]);
      const ts = computeAllocations({ amount, method: 'equal_selected', members: members.map((m) => ({ id: m.id, sortOrder: m.sort_order })), participants });
      expect(Object.fromEntries(ts.map((a) => [a.memberId, a.share]))).toEqual(Object.fromEntries(sqlRows.map((r) => [r.member_id, r.share_paisa])));
    }
  });

  it('custom splits must add up exactly; percentages must total 100%', async () => {
    await expectFail(expense(f, 'Joy', {
      title: 'Bad', category_id: food, amount_paisa: 1000, payment_source: 'group_fund', split_method: 'custom_amount',
      custom: [{ member_id: f.members.Al, amount_paisa: 600 }, { member_id: f.members.Dia, amount_paisa: 300 }],
    }), 'allocation_mismatch');
    await expectFail(expense(f, 'Joy', {
      title: 'Bad', category_id: food, amount_paisa: 1000, payment_source: 'group_fund', split_method: 'percentage',
      percent: [{ member_id: f.members.Al, basis_points: 5000 }],
    }), 'allocation_mismatch');
    const e = await expense(f, 'Joy', {
      title: 'Water', category_id: food, amount_paisa: 1000, payment_source: 'group_fund', split_method: 'custom_amount',
      custom: [{ member_id: f.members.Al, amount_paisa: 700 }, { member_id: f.members.Dia, amount_paisa: 300 }, { member_id: f.members.Joy, amount_paisa: 0 }],
    });
    expect(await admin(`select * from public.expense_allocations where expense_id = $1`, [e.id])).toHaveLength(2);
  });

  it('personal expenses affect only that member', async () => {
    const before = await balances(f);
    await expense(f, 'Joy', { title: 'Sunglasses', category_id: food, amount_paisa: 45000, payment_source: 'group_fund', split_method: 'personal', participants: [f.members.Sumaiya] });
    const own = await expense(f, 'Joy', { title: 'Own tea', category_id: food, amount_paisa: 2000, payment_source: 'member', paid_by_member_id: f.members.Nusrat, split_method: 'personal' });
    expect(own.status).toBe('approved');
    const after = await balances(f);
    for (const n of NAMES) expect(before[n] - after[n]).toBe(n === 'Sumaiya' ? 45000 : 0);
  });

  it('a fund expense cannot exceed the cash in the fund', async () => {
    const s = await summary(f);
    await expectFail(expense(f, 'Joy', { title: 'Too big', category_id: food, amount_paisa: s.available_fund_paisa + 1, payment_source: 'group_fund', split_method: 'equal_all' }), 'insufficient_fund');
  });

  it('member claims go to pending; approval posts, rejection never touches the ledger', async () => {
    await expectFail(expense(f, 'Dia', { title: 'x', category_id: food, amount_paisa: 1000, payment_source: 'group_fund', split_method: 'equal_all' }), 'forbidden');
    const claim = await expense(f, 'Dia', { title: 'CNG fare', category_id: food, amount_paisa: 40000, payment_source: 'member', paid_by_member_id: f.members.Dia, split_method: 'equal_all' });
    expect(claim.status).toBe('pending');
    expect(await admin(`select * from public.financial_ledger where source_id = $1`, [claim.id])).toHaveLength(0);
    expect((await summary(f)).pending_claims_paisa).toBe(40000);
    const [ok] = await as(f.users.Joy, `select * from public.approve_expense($1)`, [claim.id]);
    expect(ok.status).toBe('approved');
    const claim2 = await expense(f, 'Dia', { title: 'Dup', category_id: food, amount_paisa: 40000, payment_source: 'member', paid_by_member_id: f.members.Dia, split_method: 'equal_all' });
    await as(f.users.Joy, `select public.reject_expense($1, 'Duplicate of CNG fare')`, [claim2.id]);
    expect(await admin(`select * from public.financial_ledger where source_id = $1`, [claim2.id])).toHaveLength(0);
  });

  it('planned / committed expenses never reduce the cash balance until paid', async () => {
    const acc = await category(f, 'Accommodation');
    const fund = (await summary(f)).available_fund_paisa;
    const e = await expense(f, 'Al', { title: 'Hotel balance', category_id: acc, amount_paisa: 500000, payment_source: 'group_fund', split_method: 'equal_all', mode: 'planned', is_committed: true });
    expect(e.status).toBe('planned');
    let s = await summary(f);
    expect(s.available_fund_paisa).toBe(fund);
    expect(s.committed_unpaid_paisa).toBe(500000);
    await as(f.users.Joy, `select public.approve_expense($1)`, [e.id]);
    s = await summary(f);
    expect(s.available_fund_paisa).toBe(fund - 500000);
    expect(s.committed_unpaid_paisa).toBe(0);
  });

  it('corrections reverse the original and post a superseding expense', async () => {
    const e = await expense(f, 'Joy', { title: 'Lunch', category_id: food, amount_paisa: 80000, payment_source: 'group_fund', split_method: 'equal_all' });
    const fund = (await summary(f)).available_fund_paisa;
    const [n] = await as(f.users.Joy, `select * from public.correct_expense($1, $2, 'Receipt said 720', $3)`, [
      e.id, { title: 'Lunch', category_id: food, amount_paisa: 72000, payment_source: 'group_fund', split_method: 'equal_all' }, uuid(),
    ]);
    expect(n.supersedes_id).toBe(e.id);
    const [old] = await admin(`select status from public.expenses where id = $1`, [e.id]);
    expect(old.status).toBe('reversed');
    expect((await summary(f)).available_fund_paisa).toBe(fund + 8000);
    const ev = await admin(`select payload from public.notification_events where kind = 'expense_corrected' and tour_id = $1`, [f.tour]);
    expect(ev.some((r) => r.payload.old_amount_paisa === 80000 && r.payload.new_amount_paisa === 72000)).toBe(true);
  });

  it('ledger stays balanced: fund cash equals the sum of member balances', async () => {
    const [{ r }] = await as(f.users.Dia, `select public.ledger_integrity($1) as r`, [f.tour]);
    expect(r.balanced).toBe(true);
    expect(r.fund_balance_paisa).toBe(r.sum_member_balances_paisa);
  });
});

describe('reimbursements, refunds, settlement & finalisation', () => {
  let f: Fixture;
  let food: string;
  beforeAll(async () => {
    f = await createFixture();
    food = await category(f);
    for (const n of NAMES) await pay(f, n, 3000, { confirm: true }); // ৳24,000
    await expense(f, 'Joy', { title: 'Hotel', category_id: await category(f, 'Accommodation'), amount_paisa: 1600000, payment_source: 'group_fund', split_method: 'equal_all' });
    await expense(f, 'Joy', { title: 'Seafood dinner', category_id: food, amount_paisa: 240000, payment_source: 'member', paid_by_member_id: f.members.Joy, split_method: 'equal_all' });
    await expense(f, 'Joy', { title: 'Boat', category_id: food, amount_paisa: 200000, payment_source: 'member', paid_by_member_id: f.members.Dia, split_method: 'equal_selected',
      participants: [f.members.Al, f.members.Dhrubo, f.members.Joy, f.members.Dia] });
  });

  it('reimbursement is capped at what the member fronted and cannot be paid twice', async () => {
    await expectFail(as(f.users.Joy, `select public.record_disbursement($1,$2,'reimbursement',240001,'cash')`, [f.tour, f.members.Joy]), 'over_reimbursement');
    const key = uuid();
    const [r1] = await as(f.users.Joy, `select * from public.record_disbursement($1,$2,'reimbursement',240000,'bkash','RB-1',null,null,$3)`, [f.tour, f.members.Joy, key]);
    const [r2] = await as(f.users.Joy, `select * from public.record_disbursement($1,$2,'reimbursement',240000,'bkash','RB-1',null,null,$3)`, [f.tour, f.members.Joy, key]);
    expect(r1.id).toBe(r2.id); // idempotent replay
    await expectFail(as(f.users.Joy, `select public.record_disbursement($1,$2,'reimbursement',1,'cash')`, [f.tour, f.members.Joy]), 'over_reimbursement');
    const [j] = await as(f.users.Joy, `select * from public.member_financials($1) where display_name = 'Joy'`, [f.tour]);
    expect(j.unreimbursed_paisa).toBe(0);
    expect(j.reimbursed_paisa).toBe(240000);
  });

  it('refunds are limited to the member\'s positive balance', async () => {
    const b = await balances(f);
    await expectFail(as(f.users.Joy, `select public.record_disbursement($1,$2,'refund',$3,'cash')`, [f.tour, f.members.Samiha, b.Samiha + 1]), 'over_refund');
  });

  it('settlement plan zeroes every balance with at most n transfers; over-settlement is blocked', async () => {
    const plan = await as(f.users.Dia, `select * from public.settlement_plan($1)`, [f.tour]);
    const b = await balances(f);
    const s = await summary(f);
    // client mirror produces the same plan
    const ts = planSettlement(NAMES.map((n) => ({ id: f.members[n], name: n, balance: b[n] })), s.available_fund_paisa);
    expect(ts.map((t) => [t.fromId, t.toId, t.amount])).toEqual(plan.map((p) => [p.from_member_id, p.to_member_id, p.amount_paisa]));
    expect(plan.length).toBeLessThanOrEqual(NAMES.length);
    const first = plan[0];
    await expectFail(as(f.users.Joy, `select public.record_settlement($1,$2,$3,$4,'cash')`,
      [f.tour, first.from_member_id, first.to_member_id, first.amount_paisa + 1]), first.from_member_id ? 'over_settlement' : 'over_settlement');
    for (const p of plan) {
      await as(f.users.Joy, `select public.record_settlement($1,$2,$3,$4,'cash',null,null,$5)`, [f.tour, p.from_member_id, p.to_member_id, p.amount_paisa, uuid()]);
    }
    const after = await balances(f);
    expect(Object.values(after).every((v) => v === 0)).toBe(true);
    expect((await summary(f)).available_fund_paisa).toBe(0);
    expect(await as(f.users.Dia, `select * from public.settlement_plan($1)`, [f.tour])).toHaveLength(0);
    // the same settlement line cannot be paid again
    await expectFail(as(f.users.Joy, `select public.record_settlement($1,$2,$3,$4,'cash')`,
      [f.tour, plan.at(-1)!.from_member_id, plan.at(-1)!.to_member_id, plan.at(-1)!.amount_paisa]), plan.at(-1)!.from_member_id ? 'over_settlement' : 'insufficient_fund');
  });

  it('finalising locks the books; reopening requires a reason and is audited', async () => {
    await expectFail(as(f.users.Joy, `select public.finalize_tour($1,'done')`, [f.tour]), 'forbidden');
    await as(f.users.Al, `select public.finalize_tour($1,'All settled')`, [f.tour]);
    await expectFail(pay(f, 'Al', 10, { confirm: true }), 'tour_finalized');
    await expectFail(admin(`update public.tours set status = 'completed' where id = $1`, [f.tour]), 'finalize_tour');
    await expectFail(as(f.users.Al, `select public.reopen_tour($1,'')`, [f.tour]), 'reason_required');
    await as(f.users.Al, `select public.reopen_tour($1,'Late receipt found')`, [f.tour]);
    await pay(f, 'Al', 10, { confirm: true });
    const audit = await as(f.users.Al, `select reason from public.audit_logs where table_name = 'tours' and record_id = $1`, [f.tour]);
    expect(audit.map((a) => a.reason)).toContain('Reopened: Late receipt found');
  });

  it('finalisation refuses while balances are open unless forced with a reason', async () => {
    await expectFail(as(f.users.Al, `select public.finalize_tour($1,null)`, [f.tour]), 'not_settled');
    await as(f.users.Al, `select public.finalize_tour($1,'Al donates ৳10 to the fund',true)`, [f.tour]);
  });
});

describe('concurrency', () => {
  let f: Fixture;
  let food: string;
  beforeAll(async () => {
    f = await createFixture();
    food = await category(f);
    await pay(f, 'Al', 1000, { confirm: true }); // fund ৳1,000
  });

  it('two simultaneous fund expenses cannot overdraw the fund', async () => {
    const mk = () => expense(f, 'Joy', { title: 'Race', category_id: food, amount_paisa: 70000, payment_source: 'group_fund', split_method: 'equal_all' });
    const results = await Promise.allSettled([mk(), mk(), mk()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected').every((r: any) => /insufficient_fund|group fund has/.test(r.reason.hint + r.reason.message))).toBe(true);
    expect((await summary(f)).available_fund_paisa).toBe(30000);
  });

  it('confirming the same payment concurrently posts exactly once', async () => {
    const p = await pay(f, 'Dia', 500);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => as(f.users.Joy, `select public.verify_payment($1,'confirm')`, [p.id])));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await admin(`select * from public.financial_ledger where source_id = $1`, [p.id])).toHaveLength(2);
    expect(await admin(`select * from public.notification_events where event_key = $1`, ['payment_confirmed:' + p.id])).toHaveLength(1);
  });

  it('a double-tapped submission with one idempotency key creates one payment', async () => {
    const key = uuid();
    const sql = `select * from public.submit_payment($1,$2,12300,'rocket',now(),'RK-9',null,null,$3)`;
    const results = await Promise.all(Array.from({ length: 4 }, () => as(f.users.Nusrat, sql, [f.tour, f.members.Nusrat, key])));
    expect(new Set(results.map((r) => r[0].id)).size).toBe(1);
  });

  it('two settlements of the same debt in parallel: only one succeeds', async () => {
    await expense(f, 'Joy', { title: 'Dinner', category_id: food, amount_paisa: 80000, payment_source: 'member', paid_by_member_id: f.members.Joy, split_method: 'equal_selected', participants: [f.members.Joy, f.members.Samiha] });
    const results = await Promise.allSettled([1, 2].map(() =>
      as(f.users.Joy, `select public.record_settlement($1,$2,$3,30000,'cash',null,null,$4)`, [f.tour, f.members.Samiha, f.members.Joy, uuid()])));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
});

describe('budgets, notifications, polls, backup', () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await createFixture();
    for (const n of NAMES) await pay(f, n, 2000, { confirm: true });
  });

  it('budget report, suggested contribution and threshold alerts (80/90/100%) fire once each', async () => {
    await as(f.users.Joy, `update public.budgets set estimated_paisa = 1000000 where tour_id = $1 and scenario = 'standard' and budget_group = 'food'`, [f.tour]);
    await as(f.users.Joy, `update public.budgets set estimated_paisa = 2000000 where tour_id = $1 and scenario = 'standard' and budget_group = 'accommodation'`, [f.tour]);
    const food = await category(f);
    await expense(f, 'Joy', { title: 'Meals', category_id: food, amount_paisa: 850000, payment_source: 'group_fund', split_method: 'equal_all' });
    let ev = await admin(`select payload from public.notification_events where tour_id = $1 and kind = 'budget_threshold'`, [f.tour]);
    expect(ev.filter((e) => e.payload.scope === 'food').map((e) => e.payload.threshold)).toEqual([80]);
    await expense(f, 'Joy', { title: 'More meals', category_id: food, amount_paisa: 10000, payment_source: 'group_fund', split_method: 'equal_all' });
    ev = await admin(`select payload from public.notification_events where tour_id = $1 and kind = 'budget_threshold'`, [f.tour]);
    expect(ev.filter((e) => e.payload.scope === 'food').map((e) => e.payload.threshold).sort()).toEqual([80]);
    const rep = await as(f.users.Dia, `select * from public.budget_report($1) where budget_group = 'food'`, [f.tour]);
    expect(rep[0].utilization_bp).toBe(8600);
    expect(rep[0].remaining_paisa).toBe(140000);
    const s = await summary(f);
    expect(s.total_budget_paisa).toBe(3000000);
    expect(s.suggested_contribution_paisa).toBe(375000);
    expect(s.budget_utilization_bp).toBe(2866); // floor, never rounded up
    expect(Number.isInteger(s.average_cost_per_person_paisa)).toBe(true);
  });

  it('dispatcher claim uses leases so two workers never process the same event', async () => {
    await as(f.users.Al, `select public.send_test_notification($1)`, [f.tour]);
    const claimSql = `select id from public.claim_notification_events(100, 60)`;
    await expectFail(as(f.users.Al, claimSql), 'permission denied');
    const [a, b] = await Promise.all([admin(claimSql), admin(claimSql)]);
    const ids = [...a, ...b].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) await admin(`select public.finish_notification_event($1, true)`, [id]);
    expect(await admin(claimSql)).toHaveLength(0);
  });

  it('polls: single choice, vote change, anonymous results hide voters', async () => {
    const [{ id }] = await as(f.users.Dia, `select public.create_poll($1,'BBQ night?',array['Yes','No'],null,false,true,true) as id`, [f.tour]);
    const opts = await admin(`select id, label from public.poll_options where poll_id = $1 order by sort_order`, [id]);
    await expectFail(as(f.users.Al, `select public.cast_vote($1,$2::uuid[])`, [id, opts.map((o) => o.id)]), 'invalid_vote');
    await as(f.users.Al, `select public.cast_vote($1,$2::uuid[])`, [id, [opts[1].id]]);
    await as(f.users.Al, `select public.cast_vote($1,$2::uuid[])`, [id, [opts[0].id]]);
    await as(f.users.Joy, `select public.cast_vote($1,$2::uuid[])`, [id, [opts[0].id]]);
    const res = await as(f.users.Nusrat, `select * from public.poll_results($1)`, [id]);
    expect(res.map((r) => r.votes)).toEqual([2, 0]);
    expect(res[0].voters).toBeNull();
    expect(await as(f.users.Nusrat, `select * from public.poll_votes where poll_id = $1`, [id])).toHaveLength(0);
  });

  it('backup export restores into a new locked tour with identical balances', async () => {
    const [{ b }] = await as(f.users.Joy, `select public.export_tour_backup($1) as b`, [f.tour]);
    expect(b.payments.length).toBe(8);
    await expectFail(as(f.users.Dia, `select public.export_tour_backup($1)`, [f.tour]), 'forbidden');
    const [{ t }] = await as(f.users.Al, `select public.import_tour_backup($1, 'Al') as t`, [b]);
    expect(t).not.toBe(f.tour);
    const restored = await as(f.users.Al, `select display_name, balance_paisa from public.member_financials($1)`, [t]);
    const orig = await balances(f);
    for (const r of restored) expect(r.balance_paisa).toBe(orig[r.display_name]);
    const [tour] = await admin(`select status from public.tours where id = $1`, [t]);
    expect(tour.status).toBe('finalized');
    // tampered backup is refused
    const bad = structuredClone(b);
    bad.financial_ledger[0].amount_paisa += 1;
    bad.financial_ledger[1].amount_paisa += 1;
    await expectFail(as(f.users.Al, `select public.import_tour_backup($1, 'Al')`, [bad]), 'restore_mismatch');
  });

  it('payment-deadline reminders list only members who still owe, once per reminder day', async () => {
    await admin(`update public.tours set default_contribution_paisa = 300000, contribution_due_at = now() + interval '2 days' where id = $1`, [f.tour]);
    await admin(`select public.run_scheduled_jobs()`);
    await admin(`select public.run_scheduled_jobs()`); // idempotent
    const ev = await admin(`select payload from public.notification_events where tour_id = $1 and kind = 'payment_reminder' order by event_key`, [f.tour]);
    expect(ev.map((e) => e.payload.days_left).sort()).toEqual([3, 7]); // 1-day reminder not due yet
    expect(ev[0].payload.members).toHaveLength(8); // everyone paid ৳2,000 of ৳3,000
    expect(ev[0].payload.members[0].outstanding_paisa).toBe(100000);
  });

  it('demo tours never emit notifications', async () => {
    await admin(`update public.tours set is_demo = true where id = $1`, [f.tour]);
    const p = await pay(f, 'Al', 1, { confirm: true });
    expect(await admin(`select * from public.notification_events where event_key = $1`, ['payment_confirmed:' + p.id])).toHaveLength(0);
  });
});
