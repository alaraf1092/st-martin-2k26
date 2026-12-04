import pg from 'pg';

// bigint -> number (all test amounts are far below 2^53)
pg.types.setTypeParser(20, (v) => Number(v));

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 12 });

export type Row = Record<string, any>;

/** Run SQL as an authenticated Supabase user (role + JWT sub), in its own transaction. */
export async function as(user: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    if (user === 'anon') {
      await c.query('set local role anon');
    } else if (user) {
      await c.query('set local role authenticated');
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    }
    const r = await c.query(sql, params);
    await c.query('commit');
    return r.rows;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export const admin = (sql: string, params: unknown[] = []) => as(null, sql, params);

/** Expect a call to fail with the given app error hint (or message fragment). */
export async function expectFail(p: Promise<unknown>, codeOrText: string) {
  try {
    await p;
  } catch (e: any) {
    const hay = `${e.hint ?? ''} ${e.message ?? ''} ${e.code ?? ''}`;
    if (!hay.includes(codeOrText)) throw new Error(`Expected failure "${codeOrText}" but got: ${hay}`);
    return e;
  }
  throw new Error(`Expected failure "${codeOrText}" but call succeeded`);
}

export const uuid = () => crypto.randomUUID();

export interface Fixture {
  tour: string;
  users: Record<string, string>; // name -> auth user id
  members: Record<string, string>; // name -> member id
}

export const NAMES = ['Al', 'Nusrat', 'Dhrubo', 'Pushpita', 'Joy', 'Samiha', 'Sumaiya', 'Dia'];

/** Fresh tour with the 8 members, all linked through real invite codes. Al = super admin, Joy = treasurer. */
export async function createFixture(slug = 't-' + Math.random().toString(36).slice(2, 10)): Promise<Fixture> {
  const [{ id: tour }] = await admin(`select app.create_tour($1, $2, 'test', 'Saint Martin', $3) as id`, [
    'Test ' + slug, slug, NAMES,
  ]);
  const users: Record<string, string> = {};
  for (const n of NAMES) {
    const [u] = await admin(`insert into auth.users (email) values ($1) returning id`, [`${n.toLowerCase()}.${slug}@example.test`]);
    users[n] = u.id;
  }
  await admin(`select app.bootstrap_super_admin($1, $2, 'Al')`, [slug, `al.${slug}@example.test`]);
  const rows = await admin(`select id, display_name from public.tour_members where tour_id = $1`, [tour]);
  const members: Record<string, string> = Object.fromEntries(rows.map((r) => [r.display_name, r.id]));
  for (const n of NAMES.slice(1)) {
    const [{ code }] = await as(users.Al, `select public.create_invite($1) as code`, [members[n]]);
    await as(users[n], `select public.redeem_invite($1)`, [code]);
  }
  await as(users.Al, `select public.set_member_role($1, 'treasurer', true)`, [members.Joy]);
  return { tour, users, members };
}

export async function balances(f: Fixture): Promise<Record<string, number>> {
  const rows = await as(f.users.Al, `select display_name, balance_paisa from public.member_financials($1)`, [f.tour]);
  return Object.fromEntries(rows.map((r) => [r.display_name, Number(r.balance_paisa)]));
}

export async function summary(f: Fixture): Promise<Row> {
  const [{ s }] = await as(f.users.Al, `select public.tour_financial_summary($1) as s`, [f.tour]);
  return s;
}

export async function category(f: Fixture, name = 'Food and Drinks'): Promise<string> {
  const [r] = await admin(`select id from public.expense_categories where tour_id = $1 and name = $2 and parent_id is null`, [f.tour, name]);
  return r.id;
}

export async function pay(f: Fixture, who: string, taka: number, opts: { ref?: string; confirm?: boolean; method?: string } = {}) {
  const [p] = await as(
    opts.confirm ? f.users.Joy : f.users[who],
    `select * from public.submit_payment($1, $2, $3, $4::payment_method, now(), $5, null, null, $6, $7)`,
    [f.tour, f.members[who], taka * 100, opts.method ?? 'cash', opts.ref ?? null, uuid(), !!opts.confirm],
  );
  return p;
}

export async function expense(f: Fixture, by: string, payload: Row, key = uuid()) {
  const [e] = await as(f.users[by], `select * from public.create_expense($1, $2, $3)`, [f.tour, payload, key]);
  return e;
}
