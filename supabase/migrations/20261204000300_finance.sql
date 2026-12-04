-- =============================================================================
-- Financial engine: splits, ledger posting, payments, expenses, disbursements,
-- settlements, summaries, settlement plan, finalisation.
--
-- Accounting model (double entry, two account kinds):
--   contribution confirmed        fund +X        member(payer) +X
--   expense paid from fund        fund -E        member(i) -share_i        (Σ share = E)
--   expense paid by member p      member(p) +E   member(i) -share_i
--   reimbursement / refund to m   fund -X        member(m) -X
--   settlement a -> b             member(a) +X   member(b) -X
--   settlement a -> fund          member(a) +X   fund +X
--   settlement fund -> b          fund -X        member(b) -X
-- Every entry group satisfies Σ fund = Σ member, so  fund cash = Σ member balances.
-- A member balance > 0 means the group owes the member; < 0 means the member owes.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Balance primitives
-- ---------------------------------------------------------------------------
create or replace function app.fund_balance(p_tour uuid)
returns bigint language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(amount_paisa), 0)::bigint from public.financial_ledger where tour_id = p_tour and account = 'fund'
$$;

create or replace function app.member_balance(p_tour uuid, p_member uuid)
returns bigint language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(amount_paisa), 0)::bigint from public.financial_ledger
  where tour_id = p_tour and account = 'member' and member_id = p_member
$$;

create or replace function app.unreimbursed_fronted(p_tour uuid, p_member uuid)
returns bigint language sql stable security definer set search_path = public, pg_temp as $$
  select (coalesce(sum(amount_paisa) filter (where entry_type = 'member_fronted'), 0)
        + coalesce(sum(amount_paisa) filter (where entry_type = 'reimbursement'), 0))::bigint
  from public.financial_ledger where tour_id = p_tour and account = 'member' and member_id = p_member
$$;

create or replace function app.post_ledger(
  p_tour uuid, p_group uuid, p_type public.ledger_entry_type, p_account public.ledger_account,
  p_member uuid, p_amount bigint, p_source_table text, p_source_id uuid, p_memo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_amount = 0 then return; end if;
  insert into public.financial_ledger (tour_id, entry_group, entry_type, account, member_id, amount_paisa,
                                       source_table, source_id, memo, created_by)
  values (p_tour, p_group, p_type, p_account, p_member, p_amount, p_source_table, p_source_id, p_memo, auth.uid());
end $$;

-- Post exact negations of every not-yet-reversed entry group of a source record.
create or replace function app.reverse_source(p_tour uuid, p_source_table text, p_source_id uuid, p_memo text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_group uuid := gen_random_uuid(); v_count int;
begin
  insert into public.financial_ledger (tour_id, entry_group, entry_type, account, member_id, amount_paisa,
                                       is_reversal, reverses_group, source_table, source_id, memo, created_by)
  select l.tour_id, v_group, l.entry_type, l.account, l.member_id, -l.amount_paisa,
         true, l.entry_group, l.source_table, l.source_id, p_memo, auth.uid()
  from public.financial_ledger l
  where l.tour_id = p_tour and l.source_table = p_source_table and l.source_id = p_source_id and not l.is_reversal
    and not exists (select 1 from public.financial_ledger r where r.reverses_group = l.entry_group);
  get diagnostics v_count = row_count;
  if v_count = 0 then perform app.fail('nothing_to_reverse', 'No ledger entries to reverse'); end if;
  return v_group;
end $$;

-- ---------------------------------------------------------------------------
-- Split engine (server is authoritative; the client mirrors it for previews)
--  * equal splits: remainder paisa go one each to the first members by sort order
--  * percentage:   basis points (100% = 10000); largest-remainder rounding
--  * custom:       amounts must add up exactly
-- ---------------------------------------------------------------------------
create or replace function app.compute_allocations(
  p_tour uuid, p_amount bigint, p_method public.split_method, p_paid_by uuid,
  p_participants uuid[], p_custom jsonb, p_percent jsonb)
returns table (member_id uuid, share_paisa bigint, basis_points int)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_ids uuid[]; v_n int; v_base bigint; v_rem bigint; v_sum numeric; v_cnt int; v_valid int;
begin
  if p_amount is null or p_amount <= 0 then perform app.fail('invalid_amount', 'Amount must be greater than zero'); end if;

  if p_method = 'equal_all' then
    select array_agg(m.id order by m.sort_order, m.id) into v_ids
    from public.tour_members m where m.tour_id = p_tour and m.participation_status <> 'withdrawn';

  elsif p_method = 'equal_selected' then
    v_cnt := (select count(distinct x) from unnest(coalesce(p_participants, '{}')) x);
    select array_agg(m.id order by m.sort_order, m.id) into v_ids
    from public.tour_members m where m.tour_id = p_tour and m.id = any (p_participants);
    if v_cnt = 0 or coalesce(array_length(v_ids, 1), 0) <> v_cnt then
      perform app.fail('invalid_participants', 'Choose at least one valid participant');
    end if;

  elsif p_method = 'personal' then
    if coalesce(array_length(p_participants, 1), 0) > 1 then
      perform app.fail('invalid_participants', 'A personal expense belongs to exactly one member');
    end if;
    v_ids := array[coalesce(p_participants[1], p_paid_by)];
    if v_ids[1] is null or not exists (select 1 from public.tour_members m where m.id = v_ids[1] and m.tour_id = p_tour) then
      perform app.fail('invalid_participants', 'Choose the member this personal expense belongs to');
    end if;

  elsif p_method = 'custom_amount' then
    if p_custom is null or jsonb_typeof(p_custom) <> 'array' or jsonb_array_length(p_custom) = 0 then
      perform app.fail('invalid_split', 'Enter an amount for at least one member');
    end if;
    if exists (select 1 from jsonb_array_elements(p_custom) e
               where coalesce(e->>'amount_paisa', '') !~ '^[0-9]{1,12}$' or coalesce(e->>'member_id', '') = '') then
      perform app.fail('invalid_split', 'Custom amounts must be whole, non-negative paisa values');
    end if;
    select count(*), count(distinct e->>'member_id'), sum((e->>'amount_paisa')::numeric)
      into v_cnt, v_valid, v_sum from jsonb_array_elements(p_custom) e;
    if v_cnt <> v_valid then perform app.fail('invalid_split', 'A member appears twice in the split'); end if;
    if (select count(*) from jsonb_array_elements(p_custom) e join public.tour_members m
          on m.id = (e->>'member_id')::uuid and m.tour_id = p_tour) <> v_cnt then
      perform app.fail('invalid_participants', 'Split contains a member outside this tour');
    end if;
    if v_sum <> p_amount then
      perform app.fail('allocation_mismatch', format('Custom amounts add up to %s but the expense is %s',
        app.fmt_taka(v_sum::bigint), app.fmt_taka(p_amount)));
    end if;
    return query
      select (e->>'member_id')::uuid, (e->>'amount_paisa')::bigint, null::int
      from jsonb_array_elements(p_custom) e where (e->>'amount_paisa')::bigint > 0;
    return;

  elsif p_method = 'percentage' then
    if p_percent is null or jsonb_typeof(p_percent) <> 'array' or jsonb_array_length(p_percent) = 0 then
      perform app.fail('invalid_split', 'Enter a percentage for at least one member');
    end if;
    if exists (select 1 from jsonb_array_elements(p_percent) e
               where coalesce(e->>'basis_points', '') !~ '^[0-9]{1,5}$' or (e->>'basis_points')::int > 10000
                  or coalesce(e->>'member_id', '') = '') then
      perform app.fail('invalid_split', 'Percentages must be between 0 and 100 with at most two decimals');
    end if;
    select count(*), count(distinct e->>'member_id'), sum((e->>'basis_points')::int)
      into v_cnt, v_valid, v_sum from jsonb_array_elements(p_percent) e;
    if v_cnt <> v_valid then perform app.fail('invalid_split', 'A member appears twice in the split'); end if;
    if (select count(*) from jsonb_array_elements(p_percent) e join public.tour_members m
          on m.id = (e->>'member_id')::uuid and m.tour_id = p_tour) <> v_cnt then
      perform app.fail('invalid_participants', 'Split contains a member outside this tour');
    end if;
    if v_sum <> 10000 then
      perform app.fail('allocation_mismatch', format('Percentages add up to %s%% instead of 100%%', round(v_sum / 100, 2)));
    end if;
    return query
      with p as (
        select (e->>'member_id')::uuid as mid, (e->>'basis_points')::int as bp, m.sort_order as so
        from jsonb_array_elements(p_percent) e join public.tour_members m on m.id = (e->>'member_id')::uuid
        where (e->>'basis_points')::int > 0
      ), r as (
        select mid, bp, so, (p_amount * bp) / 10000 as fl, (p_amount * bp) % 10000 as frac from p
      ), ranked as (
        select r.*, row_number() over (order by frac desc, so, mid) as rn,
               p_amount - sum(fl) over () as leftover
        from r
      )
      select mid, fl + case when rn <= leftover then 1 else 0 end, bp from ranked;
    return;
  else
    perform app.fail('invalid_split', 'Unknown split method');
  end if;

  v_n := coalesce(array_length(v_ids, 1), 0);
  if v_n = 0 then perform app.fail('invalid_participants', 'There are no participants to split between'); end if;
  v_base := p_amount / v_n;
  v_rem  := p_amount % v_n;
  return query
    select x.id, v_base + case when x.ord <= v_rem then 1 else 0 end, null::int
    from unnest(v_ids) with ordinality as x(id, ord);
end $$;

-- Preview for the UI (no writes).
create or replace function public.preview_split(
  p_tour uuid, p_amount_paisa bigint, p_split_method public.split_method, p_paid_by uuid default null,
  p_participants uuid[] default null, p_custom jsonb default null, p_percent jsonb default null)
returns table (member_id uuid, share_paisa bigint, basis_points int)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.require_member(p_tour);
  return query select * from app.compute_allocations(p_tour, p_amount_paisa, p_split_method, p_paid_by,
                                                     p_participants, p_custom, p_percent);
end $$;

-- ---------------------------------------------------------------------------
-- Per-member figures (aggregates are shared with every member for transparency)
-- ---------------------------------------------------------------------------
create or replace function app.member_figures(p_tour uuid)
returns table (
  member_id uuid, display_name text, initials text, avatar_color text, avatar_path text, sort_order int,
  participation_status public.participation_status, is_linked boolean,
  target_paisa bigint, contributed_paisa bigint, pending_paisa bigint, outstanding_paisa bigint,
  fronted_paisa bigint, share_paisa bigint, reimbursed_paisa bigint, refunded_paisa bigint,
  unreimbursed_paisa bigint, settlement_net_paisa bigint, balance_paisa bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  with l as (
    select fl.member_id as mid,
      coalesce(sum(fl.amount_paisa) filter (where fl.entry_type = 'contribution'), 0)   as contributed,
      coalesce(sum(fl.amount_paisa) filter (where fl.entry_type = 'member_fronted'), 0) as fronted,
      -coalesce(sum(fl.amount_paisa) filter (where fl.entry_type = 'expense_share'), 0) as share,
      -coalesce(sum(fl.amount_paisa) filter (where fl.entry_type = 'reimbursement'), 0) as reimbursed,
      -coalesce(sum(fl.amount_paisa) filter (where fl.entry_type = 'refund'), 0)        as refunded,
      coalesce(sum(fl.amount_paisa) filter (where fl.entry_type = 'settlement'), 0)     as settled,
      coalesce(sum(fl.amount_paisa), 0) as balance
    from public.financial_ledger fl
    where fl.tour_id = p_tour and fl.account = 'member'
    group by fl.member_id
  ), pend as (
    select p.member_id as mid, sum(p.amount_paisa) as pending
    from public.payments p where p.tour_id = p_tour and p.status = 'pending' group by p.member_id
  )
  select m.id, m.display_name, m.initials, m.avatar_color, m.avatar_path, m.sort_order, m.participation_status,
         m.user_id is not null,
         t.target::bigint,
         coalesce(l.contributed, 0)::bigint,
         coalesce(pend.pending, 0)::bigint,
         greatest(t.target - coalesce(l.contributed, 0), 0)::bigint,
         coalesce(l.fronted, 0)::bigint,
         coalesce(l.share, 0)::bigint,
         coalesce(l.reimbursed, 0)::bigint,
         coalesce(l.refunded, 0)::bigint,
         (coalesce(l.fronted, 0) - coalesce(l.reimbursed, 0))::bigint,
         coalesce(l.settled, 0)::bigint,
         coalesce(l.balance, 0)::bigint
  from public.tour_members m
  join public.tours tr on tr.id = m.tour_id
  left join public.contribution_targets ct on ct.tour_id = m.tour_id and ct.member_id = m.id
  cross join lateral (select coalesce(ct.amount_paisa,
                        case when m.participation_status = 'withdrawn' then 0 else tr.default_contribution_paisa end) as target) t
  left join l on l.mid = m.id
  left join pend on pend.mid = m.id
  where m.tour_id = p_tour
  order by m.sort_order, m.display_name
$$;

create or replace function public.member_financials(p_tour uuid)
returns table (
  member_id uuid, display_name text, initials text, avatar_color text, avatar_path text, sort_order int,
  participation_status public.participation_status, is_linked boolean,
  target_paisa bigint, contributed_paisa bigint, pending_paisa bigint, outstanding_paisa bigint,
  fronted_paisa bigint, share_paisa bigint, reimbursed_paisa bigint, refunded_paisa bigint,
  unreimbursed_paisa bigint, settlement_net_paisa bigint, balance_paisa bigint)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.require_member(p_tour);
  return query select * from app.member_figures(p_tour);
end $$;

-- ---------------------------------------------------------------------------
-- Budget report per group for the active (or given) scenario
-- ---------------------------------------------------------------------------
create or replace function public.budget_report(p_tour uuid, p_scenario public.budget_scenario default null)
returns table (budget_group public.budget_group, estimated_paisa bigint, actual_paisa bigint,
               committed_paisa bigint, upcoming_paisa bigint, remaining_paisa bigint, over_budget_paisa bigint,
               utilization_bp int)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_scenario public.budget_scenario;
begin
  perform app.require_member(p_tour);
  select coalesce(p_scenario, active_scenario) into v_scenario from public.tours where id = p_tour;
  return query
    with g as (select unnest(enum_range(null::public.budget_group)) as grp),
    est as (select b.budget_group as grp, b.estimated_paisa from public.budgets b where b.tour_id = p_tour and b.scenario = v_scenario),
    act as (
      select c.budget_group as grp,
        coalesce(sum(e.amount_paisa) filter (where e.status = 'approved'), 0)::bigint as actual,
        coalesce(sum(e.amount_paisa) filter (where e.status = 'planned' and e.is_committed), 0)::bigint as committed,
        coalesce(sum(e.amount_paisa) filter (where e.status = 'planned' and not e.is_committed), 0)::bigint as upcoming
      from public.expenses e join public.expense_categories c on c.id = coalesce(e.subcategory_id, e.category_id)
      where e.tour_id = p_tour group by c.budget_group)
    select g.grp,
      coalesce(est.estimated_paisa, 0)::bigint,
      coalesce(act.actual, 0)::bigint,
      coalesce(act.committed, 0)::bigint,
      coalesce(act.upcoming, 0)::bigint,
      greatest(coalesce(est.estimated_paisa, 0) - coalesce(act.actual, 0) - coalesce(act.committed, 0) - coalesce(act.upcoming, 0), 0)::bigint,
      greatest(coalesce(act.actual, 0) + coalesce(act.committed, 0) - coalesce(est.estimated_paisa, 0), 0)::bigint,
      case when coalesce(est.estimated_paisa, 0) > 0
           then ((coalesce(act.actual, 0) * 10000) / est.estimated_paisa)::int
           else case when coalesce(act.actual, 0) > 0 then 10000 else 0 end end
    from g left join est on est.grp = g.grp left join act on act.grp = g.grp
    order by g.grp;
end $$;

-- ---------------------------------------------------------------------------
-- Tour-level dashboard numbers (single source of truth for every client)
-- ---------------------------------------------------------------------------
create or replace function app.summary(p_tour uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_tour public.tours; v_members int; v_budget bigint; v_emergency bigint; r jsonb;
  v_led record; v_exp record; v_fig record;
begin
  select * into v_tour from public.tours where id = p_tour;
  select count(*) into v_members from public.tour_members where tour_id = p_tour and participation_status <> 'withdrawn';
  select coalesce(sum(estimated_paisa), 0), coalesce(sum(estimated_paisa) filter (where budget_group = 'emergency'), 0)
    into v_budget, v_emergency from public.budgets where tour_id = p_tour and scenario = v_tour.active_scenario;
  select
    coalesce(sum(amount_paisa) filter (where account = 'fund'), 0)::bigint as fund,
    coalesce(sum(amount_paisa) filter (where account = 'fund' and entry_type = 'contribution'), 0)::bigint as collected,
    (-coalesce(sum(amount_paisa) filter (where account = 'fund' and entry_type = 'expense_fund'), 0))::bigint as fund_exp,
    coalesce(sum(amount_paisa) filter (where account = 'member' and entry_type = 'member_fronted'), 0)::bigint as member_exp,
    (-coalesce(sum(amount_paisa) filter (where account = 'member' and entry_type = 'expense_share'), 0))::bigint as allocated,
    (-coalesce(sum(amount_paisa) filter (where account = 'fund' and entry_type = 'reimbursement'), 0))::bigint as reimbursed,
    (-coalesce(sum(amount_paisa) filter (where account = 'fund' and entry_type = 'refund'), 0))::bigint as refunded,
    (coalesce(sum(amount_paisa) filter (where account = 'fund' and entry_type = 'settlement' and amount_paisa > 0 and not is_reversal), 0)
      - coalesce(sum(-amount_paisa) filter (where account = 'fund' and entry_type = 'settlement' and amount_paisa < 0 and is_reversal), 0))::bigint as settle_in,
    count(*) as entries
  into v_led from public.financial_ledger where tour_id = p_tour;
  select
    coalesce(sum(amount_paisa) filter (where status = 'planned' and not is_committed), 0)::bigint as upcoming,
    coalesce(sum(amount_paisa) filter (where status = 'planned' and is_committed), 0)::bigint as committed,
    coalesce(sum(amount_paisa) filter (where status = 'pending'), 0)::bigint as claims,
    count(*) filter (where status = 'pending') as claims_n
  into v_exp from public.expenses where tour_id = p_tour;
  select coalesce(sum(target_paisa), 0)::bigint as expected, coalesce(sum(outstanding_paisa), 0)::bigint as outstanding,
         coalesce(sum(pending_paisa), 0)::bigint as pending,
         count(*) filter (where pending_paisa > 0) as pending_members
    into v_fig from app.member_figures(p_tour);

  r := jsonb_build_object(
    'tour_id', p_tour,
    'status', v_tour.status,
    'scenario', v_tour.active_scenario,
    'member_count', v_members,
    'total_budget_paisa', v_budget,
    'emergency_reserve_paisa', v_emergency,
    'default_contribution_paisa', v_tour.default_contribution_paisa,
    'suggested_contribution_paisa', case when v_members > 0 then ((v_budget + v_members * 100 - 1) / (v_members * 100)) * 100 else 0 end,
    'expected_collection_paisa', v_fig.expected,
    'confirmed_collection_paisa', v_led.collected,
    'pending_verification_paisa', v_fig.pending,
    'pending_verification_members', v_fig.pending_members,
    'outstanding_payments_paisa', v_fig.outstanding,
    'confirmed_expenses_paisa', v_led.allocated,
    'fund_expenses_paisa', v_led.fund_exp,
    'member_funded_expenses_paisa', v_led.member_exp,
    'available_fund_paisa', v_led.fund,
    'reimbursements_paid_paisa', v_led.reimbursed,
    'refunds_paid_paisa', v_led.refunded,
    'settlements_into_fund_paisa', v_led.settle_in,
    'upcoming_expenses_paisa', v_exp.upcoming,
    'committed_unpaid_paisa', v_exp.committed,
    'pending_claims_paisa', v_exp.claims,
    'pending_claims_count', v_exp.claims_n,
    'remaining_projected_budget_paisa', v_budget - v_led.allocated - v_exp.upcoming - v_exp.committed,
    'average_cost_per_person_paisa', case when v_members > 0 then v_led.allocated / v_members else 0 end,
    'budget_utilization_bp', case when v_budget > 0 then (v_led.allocated * 10000 / v_budget)::int else 0 end,
    'ledger_entries', v_led.entries,
    'generated_at', now()
  );
  return r;
end $$;

create or replace function public.tour_financial_summary(p_tour uuid)
returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.require_member(p_tour);
  return app.summary(p_tour);
end $$;

-- ---------------------------------------------------------------------------
-- Budget threshold alerts (80/90/100% by default), each fired once per budget value
-- ---------------------------------------------------------------------------
create or replace function app.check_budget_thresholds(p_tour uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_tour public.tours; v_th int[]; rec record; t int; v_total_est bigint := 0; v_total_act bigint := 0;
begin
  select * into v_tour from public.tours where id = p_tour;
  select budget_alert_thresholds into v_th from public.tour_settings where tour_id = p_tour;
  select coalesce(sum(amount_paisa), 0) into v_total_act from public.expenses where tour_id = p_tour and status = 'approved';
  for rec in
    select b.budget_group as grp, b.estimated_paisa as est,
      coalesce((select sum(e.amount_paisa) from public.expenses e
                join public.expense_categories c on c.id = coalesce(e.subcategory_id, e.category_id)
                where e.tour_id = p_tour and e.status = 'approved' and c.budget_group = b.budget_group), 0) as act
    from public.budgets b
    where b.tour_id = p_tour and b.scenario = v_tour.active_scenario and b.estimated_paisa > 0
  loop
    v_total_est := v_total_est + rec.est;
    foreach t in array coalesce(v_th, '{}') loop
      if rec.act * 100 >= rec.est * t then
        perform app.enqueue_notification(p_tour,
          format('budget:%s:%s:%s:%s:%s', p_tour, v_tour.active_scenario, rec.grp, t, rec.est), 'budget_threshold',
          jsonb_build_object('scope', rec.grp, 'threshold', t, 'estimated_paisa', rec.est, 'actual_paisa', rec.act));
      end if;
    end loop;
  end loop;
  if v_total_est > 0 then
    foreach t in array coalesce(v_th, '{}') loop
      if v_total_act * 100 >= v_total_est * t then
        perform app.enqueue_notification(p_tour,
          format('budget:%s:%s:total:%s:%s', p_tour, v_tour.active_scenario, t, v_total_est), 'budget_threshold',
          jsonb_build_object('scope', 'total', 'threshold', t, 'estimated_paisa', v_total_est, 'actual_paisa', v_total_act));
      end if;
    end loop;
  end if;
end $$;

-- =============================================================================
-- PAYMENTS (contributions into the group fund)
-- =============================================================================
create or replace function app.confirm_payment(p_payment uuid, p_reason text)
returns public.payments language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.payments; v_group uuid := gen_random_uuid(); v_name text;
begin
  select * into v from public.payments where id = p_payment for update;
  if v.status <> 'pending' then
    perform app.fail('invalid_state', format('Payment is already %s', v.status));
  end if;
  perform app.assert_not_finalized(v.tour_id);
  perform app.set_audit_context(coalesce(p_reason, 'Payment confirmed'), v_group);
  update public.payments set status = 'confirmed', verified_by = auth.uid(), verified_at = now()
    where id = p_payment returning * into v;
  perform app.post_ledger(v.tour_id, v_group, 'contribution', 'fund',   null,        v.amount_paisa, 'payments', v.id, 'Contribution received');
  perform app.post_ledger(v.tour_id, v_group, 'contribution', 'member', v.member_id, v.amount_paisa, 'payments', v.id, 'Contribution received');
  insert into public.payment_verifications (payment_id, action, actor, reason) values (v.id, 'confirmed', auth.uid(), p_reason);
  select display_name into v_name from public.tour_members where id = v.member_id;
  perform app.enqueue_notification(v.tour_id, 'payment_confirmed:' || v.id, 'payment_confirmed', jsonb_build_object(
    'payment_id', v.id, 'member_id', v.member_id, 'member', v_name, 'amount_paisa', v.amount_paisa,
    'method', v.method, 'status', 'confirmed',
    'total_collected_paisa', (select coalesce(sum(amount_paisa), 0) from public.financial_ledger
                              where tour_id = v.tour_id and account = 'fund' and entry_type = 'contribution'),
    'available_fund_paisa', app.fund_balance(v.tour_id)));
  return v;
end $$;

create or replace function public.submit_payment(
  p_tour uuid, p_member uuid, p_amount_paisa bigint, p_method public.payment_method,
  p_paid_at timestamptz default null, p_transaction_ref text default null, p_proof_path text default null,
  p_notes text default null, p_idempotency_key uuid default null, p_confirm boolean default false)
returns public.payments language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_me uuid; v_admin boolean; v public.payments; v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_ref text := nullif(btrim(p_transaction_ref), '');
begin
  v_me := app.require_member(p_tour);
  v_admin := app.is_finance_admin(p_tour);
  select * into v from public.payments where tour_id = p_tour and idempotency_key = v_key;
  if found then return v; end if;   -- idempotent replay (double tap / retry)
  perform app.rate_limit('submit_payment', 30, interval '10 minutes');
  if p_member is distinct from v_me and not v_admin then
    perform app.fail('forbidden', 'You can only submit your own payments');
  end if;
  if p_confirm and not v_admin then perform app.fail('forbidden', 'Only the treasurer or super admin can confirm payments'); end if;
  if not exists (select 1 from public.tour_members where id = p_member and tour_id = p_tour) then
    perform app.fail('invalid_member', 'Member not found in this tour');
  end if;
  if p_amount_paisa is null or p_amount_paisa <= 0 then perform app.fail('invalid_amount', 'Amount must be greater than zero'); end if;
  if p_method in ('bkash', 'nagad', 'rocket', 'bank_transfer') and v_ref is null then
    perform app.fail('reference_required', 'Enter the transaction ID for mobile banking or bank transfers');
  end if;
  if p_proof_path is not null and p_proof_path not like p_tour::text || '/' || p_member::text || '/%' then
    perform app.fail('invalid_proof', 'Payment proof must be uploaded to your own folder');
  end if;
  if p_paid_at is not null and p_paid_at > now() + interval '10 minutes' then
    perform app.fail('invalid_date', 'Payment date cannot be in the future');
  end if;
  perform app.assert_not_finalized(p_tour);
  perform app.lock_tour(p_tour);
  begin
    insert into public.payments (tour_id, member_id, amount_paisa, paid_at, method, transaction_ref, proof_path, notes,
                                 status, submitted_by, idempotency_key)
    values (p_tour, p_member, p_amount_paisa, coalesce(p_paid_at, now()), p_method, v_ref, p_proof_path,
            nullif(btrim(p_notes), ''), 'pending', auth.uid(), v_key)
    returning * into v;
  exception when unique_violation then
    select * into v from public.payments where tour_id = p_tour and idempotency_key = v_key;
    if found then return v; end if;
    perform app.fail('duplicate_payment', 'This transaction ID has already been submitted');
  end;
  insert into public.payment_verifications (payment_id, action, actor) values (v.id, 'submitted', auth.uid());
  if p_confirm then
    v := app.confirm_payment(v.id, 'Recorded and confirmed by treasurer');
  end if;
  return v;
end $$;

create or replace function public.verify_payment(p_payment uuid, p_action text, p_reason text default null)
returns public.payments language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.payments;
begin
  select * into v from public.payments where id = p_payment;
  if not found then perform app.fail('not_found', 'Payment not found'); end if;
  perform app.require_role(v.tour_id, array['super_admin', 'treasurer']::public.app_role[]);
  perform app.lock_tour(v.tour_id);
  if p_action = 'confirm' then
    return app.confirm_payment(p_payment, p_reason);
  elsif p_action = 'reject' then
    if nullif(btrim(p_reason), '') is null then perform app.fail('reason_required', 'Give a reason for rejecting'); end if;
    select * into v from public.payments where id = p_payment for update;
    if v.status <> 'pending' then perform app.fail('invalid_state', format('Payment is already %s', v.status)); end if;
    perform app.set_audit_context(p_reason);
    update public.payments set status = 'rejected', verified_by = auth.uid(), verified_at = now(), rejection_reason = p_reason
      where id = p_payment returning * into v;
    insert into public.payment_verifications (payment_id, action, actor, reason) values (v.id, 'rejected', auth.uid(), p_reason);
    return v;
  end if;
  perform app.fail('invalid_action', 'Action must be confirm or reject');
end $$;

create or replace function public.reverse_payment(p_payment uuid, p_reason text)
returns public.payments language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.payments; v_group uuid; v_name text;
begin
  select * into v from public.payments where id = p_payment;
  if not found then perform app.fail('not_found', 'Payment not found'); end if;
  perform app.require_role(v.tour_id, array['super_admin', 'treasurer']::public.app_role[]);
  if nullif(btrim(p_reason), '') is null then perform app.fail('reason_required', 'A reason is required to reverse a payment'); end if;
  perform app.lock_tour(v.tour_id);
  perform app.assert_not_finalized(v.tour_id);
  select * into v from public.payments where id = p_payment for update;
  if v.status <> 'confirmed' then perform app.fail('invalid_state', 'Only confirmed payments can be reversed'); end if;
  v_group := app.reverse_source(v.tour_id, 'payments', v.id, 'Reversal: ' || p_reason);
  perform app.set_audit_context(p_reason, v_group);
  update public.payments set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reversal_reason = p_reason
    where id = p_payment returning * into v;
  insert into public.payment_verifications (payment_id, action, actor, reason) values (v.id, 'reversed', auth.uid(), p_reason);
  select display_name into v_name from public.tour_members where id = v.member_id;
  perform app.enqueue_notification(v.tour_id, 'payment_reversed:' || v.id, 'payment_reversed', jsonb_build_object(
    'payment_id', v.id, 'member', v_name, 'amount_paisa', v.amount_paisa, 'method', v.method, 'reason', p_reason,
    'available_fund_paisa', app.fund_balance(v.tour_id)));
  return v;
end $$;

-- Members may withdraw their own pending submission.
create or replace function public.cancel_pending_payment(p_payment uuid)
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.payments; v_me uuid;
begin
  select * into v from public.payments where id = p_payment for update;
  if not found then perform app.fail('not_found', 'Payment not found'); end if;
  v_me := app.require_member(v.tour_id);
  if v.member_id <> v_me and not app.is_finance_admin(v.tour_id) then perform app.fail('forbidden', 'Not your payment'); end if;
  if v.status <> 'pending' then perform app.fail('invalid_state', 'Only pending payments can be cancelled'); end if;
  perform app.set_audit_context('Pending payment withdrawn');
  delete from public.payments where id = p_payment;
end $$;

-- Transparent, sanitised feed of all payments (no references, notes or proofs).
create or replace function public.payment_feed(p_tour uuid)
returns table (id uuid, member_id uuid, amount_paisa bigint, method public.payment_method, status public.payment_status,
               paid_at timestamptz, verified_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.require_member(p_tour);
  return query select p.id, p.member_id, p.amount_paisa, p.method, p.status, p.paid_at, p.verified_at, p.created_at
    from public.payments p where p.tour_id = p_tour order by p.paid_at desc;
end $$;

-- =============================================================================
-- EXPENSES
-- =============================================================================
create or replace function app.post_expense(p_expense uuid, p_notify boolean)
returns public.expenses language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.expenses; v_group uuid := gen_random_uuid(); a record; v_fund bigint; v_cat text; v_by text;
begin
  select * into v from public.expenses where id = p_expense for update;
  perform app.assert_not_finalized(v.tour_id);
  if v.payment_source = 'group_fund' then
    v_fund := app.fund_balance(v.tour_id);
    if v_fund < v.amount_paisa then
      perform app.fail('insufficient_fund', format('The group fund has %s but this expense is %s. Record it as paid by a member instead.',
        app.fmt_taka(v_fund), app.fmt_taka(v.amount_paisa)));
    end if;
    perform app.post_ledger(v.tour_id, v_group, 'expense_fund', 'fund', null, -v.amount_paisa, 'expenses', v.id, v.title);
  else
    perform app.post_ledger(v.tour_id, v_group, 'member_fronted', 'member', v.paid_by_member_id, v.amount_paisa, 'expenses', v.id, v.title);
  end if;
  for a in select * from public.expense_allocations where expense_id = v.id loop
    perform app.post_ledger(v.tour_id, v_group, 'expense_share', 'member', a.member_id, -a.share_paisa, 'expenses', v.id, v.title);
  end loop;
  perform app.set_audit_context(coalesce(nullif(current_setting('app.change_reason', true), ''), 'Expense approved'), v_group);
  update public.expenses set status = 'approved', approved_by = auth.uid(), approved_at = now()
    where id = v.id returning * into v;
  if p_notify then
    select name into v_cat from public.expense_categories where id = v.category_id;
    select m.display_name into v_by from public.tour_members m where m.tour_id = v.tour_id and m.user_id = v.recorded_by;
    perform app.enqueue_notification(v.tour_id, 'expense_approved:' || v.id, 'expense_approved', jsonb_build_object(
      'expense_id', v.id, 'title', v.title, 'category', v_cat, 'amount_paisa', v.amount_paisa,
      'payment_source', v.payment_source,
      'paid_by', (select display_name from public.tour_members where id = v.paid_by_member_id),
      'recorded_by', coalesce(v_by, 'Admin'),
      'available_fund_paisa', app.fund_balance(v.tour_id)));
  end if;
  perform app.check_budget_thresholds(v.tour_id);
  return v;
end $$;

-- Payload keys: title, category_id, subcategory_id, amount_paisa, spent_at, payment_source,
-- paid_by_member_id, split_method, participants[], custom[{member_id,amount_paisa}],
-- percent[{member_id,basis_points}], vendor, description, location, transaction_ref,
-- receipt_path, booking_id, is_advance, mode ('record' | 'planned'), is_committed
create or replace function app.insert_expense(p_tour uuid, p jsonb, p_key uuid, p_status public.expense_status, p_supersedes uuid)
returns public.expenses language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v public.expenses; v_amount bigint; v_source public.payment_source; v_paid_by uuid; v_method public.split_method;
  v_cat uuid; v_sub uuid; v_parts uuid[];
begin
  if coalesce(p->>'amount_paisa', '') !~ '^[0-9]{1,12}$' then perform app.fail('invalid_amount', 'Enter a valid amount'); end if;
  v_amount := (p->>'amount_paisa')::bigint;
  if v_amount <= 0 then perform app.fail('invalid_amount', 'Amount must be greater than zero'); end if;
  v_source := coalesce(p->>'payment_source', 'group_fund')::public.payment_source;
  v_paid_by := nullif(p->>'paid_by_member_id', '')::uuid;
  if v_source = 'group_fund' then v_paid_by := null; end if;
  if v_source = 'member' and (v_paid_by is null or not exists (select 1 from public.tour_members where id = v_paid_by and tour_id = p_tour)) then
    perform app.fail('invalid_member', 'Choose which member paid');
  end if;
  v_method := coalesce(p->>'split_method', 'equal_all')::public.split_method;
  v_cat := nullif(p->>'category_id', '')::uuid;
  v_sub := nullif(p->>'subcategory_id', '')::uuid;
  if not exists (select 1 from public.expense_categories where id = v_cat and tour_id = p_tour and parent_id is null) then
    perform app.fail('invalid_category', 'Choose a category');
  end if;
  if v_sub is not null and not exists (select 1 from public.expense_categories where id = v_sub and parent_id = v_cat) then
    perform app.fail('invalid_category', 'Subcategory does not belong to the category');
  end if;
  if nullif(p->>'receipt_path', '') is not null and (p->>'receipt_path') not like p_tour::text || '/%' then
    perform app.fail('invalid_receipt', 'Receipt must be uploaded for this tour');
  end if;
  if nullif(p->>'booking_id', '') is not null and not exists (select 1 from public.bookings where id = (p->>'booking_id')::uuid and tour_id = p_tour) then
    perform app.fail('invalid_booking', 'Booking not found');
  end if;
  select array_agg(x::uuid) into v_parts from jsonb_array_elements_text(coalesce(p->'participants', '[]'::jsonb)) x;

  insert into public.expenses (tour_id, title, category_id, subcategory_id, amount_paisa, spent_at, payment_source,
     paid_by_member_id, split_method, vendor, description, location, transaction_ref, receipt_path, booking_id,
     is_advance, is_committed, status, split_spec, recorded_by, supersedes_id, idempotency_key)
  values (p_tour, btrim(p->>'title'), v_cat, v_sub, v_amount, coalesce((p->>'spent_at')::timestamptz, now()), v_source,
     v_paid_by, v_method, nullif(btrim(p->>'vendor'), ''), nullif(btrim(p->>'description'), ''),
     nullif(btrim(p->>'location'), ''), nullif(btrim(p->>'transaction_ref'), ''), nullif(p->>'receipt_path', ''),
     nullif(p->>'booking_id', '')::uuid, coalesce((p->>'is_advance')::boolean, false),
     p_status = 'planned' and coalesce((p->>'is_committed')::boolean, false), p_status,
     jsonb_build_object('participants', coalesce(p->'participants', '[]'::jsonb), 'custom', coalesce(p->'custom', '[]'::jsonb),
                        'percent', coalesce(p->'percent', '[]'::jsonb)),
     auth.uid(), p_supersedes, p_key)
  returning * into v;

  insert into public.expense_allocations (expense_id, member_id, share_paisa, basis_points)
  select v.id, a.member_id, a.share_paisa, a.basis_points
  from app.compute_allocations(p_tour, v_amount, v_method, v_paid_by, v_parts, p->'custom', p->'percent') a;
  return v;
end $$;

create or replace function public.create_expense(p_tour uuid, p_payload jsonb, p_idempotency_key uuid default null)
returns public.expenses language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_me uuid; v_admin boolean; v public.expenses; v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_mode text := coalesce(p_payload->>'mode', 'record'); v_status public.expense_status;
begin
  v_me := app.require_member(p_tour);
  v_admin := app.is_finance_admin(p_tour);
  select * into v from public.expenses where tour_id = p_tour and idempotency_key = v_key;
  if found then return v; end if;
  perform app.rate_limit('create_expense', 60, interval '10 minutes');
  perform app.assert_not_finalized(p_tour);
  if nullif(btrim(p_payload->>'title'), '') is null then perform app.fail('title_required', 'Give the expense a title'); end if;

  if v_admin then
    v_status := case when v_mode = 'planned' then 'planned' else 'approved' end;
  else
    if v_mode = 'planned' then perform app.fail('forbidden', 'Only admins can add planned expenses'); end if;
    if not (select allow_member_expense_claims from public.tour_settings where tour_id = p_tour) then
      perform app.fail('forbidden', 'Expense claims are disabled for members');
    end if;
    if coalesce(p_payload->>'payment_source', '') <> 'member' or (p_payload->>'paid_by_member_id')::uuid is distinct from v_me then
      perform app.fail('forbidden', 'Members can only claim expenses they paid personally');
    end if;
    v_status := 'pending';
  end if;

  perform app.lock_tour(p_tour);
  perform app.set_audit_context(case v_status when 'approved' then 'Expense recorded' when 'planned' then 'Planned expense' else 'Expense claim submitted' end);
  begin
    v := app.insert_expense(p_tour, p_payload,  v_key, case when v_status = 'approved' then 'pending' else v_status end, null);
  exception when unique_violation then
    select * into v from public.expenses where tour_id = p_tour and idempotency_key = v_key;
    if found then return v; end if;
    raise;
  end;
  if v_status = 'approved' then
    v := app.post_expense(v.id, true);
  end if;
  return v;
end $$;

create or replace function public.approve_expense(p_expense uuid, p_payment_source public.payment_source default null,
                                                  p_paid_by uuid default null)
returns public.expenses language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.expenses;
begin
  select * into v from public.expenses where id = p_expense;
  if not found then perform app.fail('not_found', 'Expense not found'); end if;
  perform app.require_role(v.tour_id, array['super_admin', 'treasurer']::public.app_role[]);
  perform app.lock_tour(v.tour_id);
  select * into v from public.expenses where id = p_expense for update;
  if v.status not in ('pending', 'planned') then perform app.fail('invalid_state', format('Expense is already %s', v.status)); end if;
  perform app.set_audit_context(case when v.status = 'planned' then 'Planned expense paid' else 'Expense claim approved' end);
  if v.status = 'planned' and p_payment_source is not null then
    if p_payment_source = 'member' and not exists (select 1 from public.tour_members where id = p_paid_by and tour_id = v.tour_id) then
      perform app.fail('invalid_member', 'Choose which member paid');
    end if;
    update public.expenses set payment_source = p_payment_source,
      paid_by_member_id = case when p_payment_source = 'member' then p_paid_by end,
      spent_at = greatest(spent_at, now() - interval '1 day'), is_committed = false
    where id = p_expense;
  end if;
  return app.post_expense(p_expense, true);
end $$;

create or replace function public.reject_expense(p_expense uuid, p_reason text)
returns public.expenses language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.expenses;
begin
  select * into v from public.expenses where id = p_expense;
  if not found then perform app.fail('not_found', 'Expense not found'); end if;
  perform app.require_role(v.tour_id, array['super_admin', 'treasurer']::public.app_role[]);
  if nullif(btrim(p_reason), '') is null then perform app.fail('reason_required', 'Give a reason for rejecting'); end if;
  select * into v from public.expenses where id = p_expense for update;
  if v.status <> 'pending' then perform app.fail('invalid_state', 'Only pending claims can be rejected'); end if;
  perform app.set_audit_context(p_reason);
  update public.expenses set status = 'rejected', rejection_reason = p_reason where id = p_expense returning * into v;
  return v;
end $$;

-- Remove a planned item or withdraw an own pending claim (never touches the ledger).
create or replace function public.cancel_expense(p_expense uuid)
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.expenses; v_me uuid;
begin
  select * into v from public.expenses where id = p_expense for update;
  if not found then perform app.fail('not_found', 'Expense not found'); end if;
  v_me := app.require_member(v.tour_id);
  if v.status = 'planned' then
    perform app.require_role(v.tour_id, array['super_admin', 'treasurer']::public.app_role[]);
  elsif v.status = 'pending' then
    if v.paid_by_member_id is distinct from v_me and not app.is_finance_admin(v.tour_id) then
      perform app.fail('forbidden', 'Not your claim');
    end if;
  else
    perform app.fail('invalid_state', 'Approved expenses must be reversed, not deleted');
  end if;
  perform app.set_audit_context('Expense removed before posting');
  delete from public.expenses where id = p_expense;
end $$;

create or replace function app.reverse_expense_internal(p_expense uuid, p_reason text)
returns public.expenses language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.expenses; v_group uuid;
begin
  select * into v from public.expenses where id = p_expense for update;
  if v.status <> 'approved' then perform app.fail('invalid_state', 'Only approved expenses can be reversed'); end if;
  perform app.assert_not_finalized(v.tour_id);
  v_group := app.reverse_source(v.tour_id, 'expenses', v.id, 'Reversal: ' || p_reason);
  perform app.set_audit_context(p_reason, v_group);
  update public.expenses set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reversal_reason = p_reason
    where id = p_expense returning * into v;
  return v;
end $$;

create or replace function public.reverse_expense(p_expense uuid, p_reason text)
returns public.expenses language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.expenses;
begin
  select * into v from public.expenses where id = p_expense;
  if not found then perform app.fail('not_found', 'Expense not found'); end if;
  perform app.require_role(v.tour_id, array['super_admin', 'treasurer']::public.app_role[]);
  if nullif(btrim(p_reason), '') is null then perform app.fail('reason_required', 'A reason is required'); end if;
  perform app.lock_tour(v.tour_id);
  v := app.reverse_expense_internal(p_expense, p_reason);
  perform app.enqueue_notification(v.tour_id, 'expense_reversed:' || v.id, 'expense_corrected', jsonb_build_object(
    'expense_id', v.id, 'title', v.title, 'old_amount_paisa', v.amount_paisa, 'new_amount_paisa', 0,
    'reason', p_reason, 'available_fund_paisa', app.fund_balance(v.tour_id)));
  return v;
end $$;

-- Correction = reversal of the original + a new approved expense that supersedes it.
create or replace function public.correct_expense(p_expense uuid, p_payload jsonb, p_reason text, p_idempotency_key uuid default null)
returns public.expenses language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_old public.expenses; v_new public.expenses; v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
begin
  select * into v_old from public.expenses where id = p_expense;
  if not found then perform app.fail('not_found', 'Expense not found'); end if;
  perform app.require_role(v_old.tour_id, array['super_admin', 'treasurer']::public.app_role[]);
  select * into v_new from public.expenses where tour_id = v_old.tour_id and idempotency_key = v_key;
  if found then return v_new; end if;
  if nullif(btrim(p_reason), '') is null then perform app.fail('reason_required', 'A reason is required for a correction'); end if;
  perform app.lock_tour(v_old.tour_id);
  v_old := app.reverse_expense_internal(p_expense, 'Corrected: ' || p_reason);
  perform app.set_audit_context('Correction of ' || v_old.id || ': ' || p_reason);
  v_new := app.insert_expense(v_old.tour_id, p_payload, v_key, 'pending', v_old.id);
  v_new := app.post_expense(v_new.id, false);
  perform app.enqueue_notification(v_old.tour_id, 'expense_corrected:' || v_new.id, 'expense_corrected', jsonb_build_object(
    'expense_id', v_new.id, 'title', v_new.title, 'old_amount_paisa', v_old.amount_paisa,
    'new_amount_paisa', v_new.amount_paisa, 'reason', p_reason, 'available_fund_paisa', app.fund_balance(v_old.tour_id)));
  return v_new;
end $$;

-- =============================================================================
-- DISBURSEMENTS (fund -> member): reimbursements & refunds
-- =============================================================================
create or replace function public.record_disbursement(
  p_tour uuid, p_member uuid, p_kind public.disbursement_kind, p_amount_paisa bigint, p_method public.payment_method,
  p_reference text default null, p_notes text default null, p_related_expense uuid default null,
  p_idempotency_key uuid default null)
returns public.disbursements language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.disbursements; v_key uuid := coalesce(p_idempotency_key, gen_random_uuid()); v_group uuid := gen_random_uuid();
        v_fund bigint; v_cap bigint; v_name text;
begin
  perform app.require_role(p_tour, array['super_admin', 'treasurer']::public.app_role[]);
  select * into v from public.disbursements where tour_id = p_tour and idempotency_key = v_key;
  if found then return v; end if;
  if p_amount_paisa is null or p_amount_paisa <= 0 then perform app.fail('invalid_amount', 'Amount must be greater than zero'); end if;
  if not exists (select 1 from public.tour_members where id = p_member and tour_id = p_tour) then
    perform app.fail('invalid_member', 'Member not found');
  end if;
  perform app.assert_not_finalized(p_tour);
  perform app.lock_tour(p_tour);
  v_fund := app.fund_balance(p_tour);
  if v_fund < p_amount_paisa then
    perform app.fail('insufficient_fund', format('The group fund only has %s', app.fmt_taka(v_fund)));
  end if;
  if p_kind = 'reimbursement' then
    v_cap := app.unreimbursed_fronted(p_tour, p_member);
    if p_amount_paisa > v_cap then
      perform app.fail('over_reimbursement', format('Only %s is still owed to this member for expenses they paid', app.fmt_taka(v_cap)));
    end if;
  else
    v_cap := app.member_balance(p_tour, p_member);
    if p_amount_paisa > v_cap then
      perform app.fail('over_refund', format('This member''s refundable balance is %s', app.fmt_taka(greatest(v_cap, 0))));
    end if;
  end if;
  perform app.set_audit_context(initcap(p_kind::text) || ' paid', v_group);
  insert into public.disbursements (tour_id, member_id, kind, amount_paisa, method, reference, related_expense_id, notes,
                                    recorded_by, idempotency_key)
  values (p_tour, p_member, p_kind, p_amount_paisa, p_method, nullif(btrim(p_reference), ''), p_related_expense,
          nullif(btrim(p_notes), ''), auth.uid(), v_key)
  returning * into v;
  perform app.post_ledger(p_tour, v_group, p_kind::text::public.ledger_entry_type, 'fund',   null,     -p_amount_paisa, 'disbursements', v.id, initcap(p_kind::text));
  perform app.post_ledger(p_tour, v_group, p_kind::text::public.ledger_entry_type, 'member', p_member, -p_amount_paisa, 'disbursements', v.id, initcap(p_kind::text));
  select display_name into v_name from public.tour_members where id = p_member;
  perform app.enqueue_notification(p_tour, 'disbursement:' || v.id, 'refund_processed', jsonb_build_object(
    'disbursement_id', v.id, 'kind', p_kind, 'member', v_name, 'amount_paisa', p_amount_paisa, 'method', p_method,
    'available_fund_paisa', app.fund_balance(p_tour)));
  return v;
end $$;

create or replace function public.reverse_disbursement(p_disbursement uuid, p_reason text)
returns public.disbursements language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.disbursements; v_group uuid;
begin
  select * into v from public.disbursements where id = p_disbursement;
  if not found then perform app.fail('not_found', 'Record not found'); end if;
  perform app.require_role(v.tour_id, array['super_admin', 'treasurer']::public.app_role[]);
  if nullif(btrim(p_reason), '') is null then perform app.fail('reason_required', 'A reason is required'); end if;
  perform app.lock_tour(v.tour_id);
  perform app.assert_not_finalized(v.tour_id);
  select * into v from public.disbursements where id = p_disbursement for update;
  if v.status <> 'completed' then perform app.fail('invalid_state', 'Already reversed'); end if;
  v_group := app.reverse_source(v.tour_id, 'disbursements', v.id, 'Reversal: ' || p_reason);
  perform app.set_audit_context(p_reason, v_group);
  update public.disbursements set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reversal_reason = p_reason
    where id = p_disbursement returning * into v;
  return v;
end $$;

-- =============================================================================
-- SETTLEMENTS
-- =============================================================================
create or replace function public.record_settlement(
  p_tour uuid, p_from_member uuid, p_to_member uuid, p_amount_paisa bigint, p_method public.payment_method,
  p_reference text default null, p_notes text default null, p_idempotency_key uuid default null)
returns public.settlements language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.settlements; v_key uuid := coalesce(p_idempotency_key, gen_random_uuid()); v_group uuid := gen_random_uuid();
        v_bal bigint;
begin
  perform app.require_role(p_tour, array['super_admin', 'treasurer']::public.app_role[]);
  select * into v from public.settlements where tour_id = p_tour and idempotency_key = v_key;
  if found then return v; end if;
  if p_amount_paisa is null or p_amount_paisa <= 0 then perform app.fail('invalid_amount', 'Amount must be greater than zero'); end if;
  if p_from_member is null and p_to_member is null then perform app.fail('invalid_settlement', 'Choose who pays and who receives'); end if;
  if p_from_member = p_to_member then perform app.fail('invalid_settlement', 'A member cannot pay themselves'); end if;
  if (p_from_member is not null and not exists (select 1 from public.tour_members where id = p_from_member and tour_id = p_tour))
     or (p_to_member is not null and not exists (select 1 from public.tour_members where id = p_to_member and tour_id = p_tour)) then
    perform app.fail('invalid_member', 'Member not found');
  end if;
  perform app.assert_not_finalized(p_tour);
  perform app.lock_tour(p_tour);
  -- Guard against paying the same debt twice: a transfer may never flip anyone's sign.
  if p_from_member is not null then
    v_bal := app.member_balance(p_tour, p_from_member);
    if v_bal + p_amount_paisa > 0 then
      perform app.fail('over_settlement', format('This member only owes %s', app.fmt_taka(greatest(-v_bal, 0))));
    end if;
  else
    v_bal := app.fund_balance(p_tour);
    if v_bal < p_amount_paisa then perform app.fail('insufficient_fund', format('The group fund only has %s', app.fmt_taka(v_bal))); end if;
  end if;
  if p_to_member is not null then
    v_bal := app.member_balance(p_tour, p_to_member);
    if v_bal - p_amount_paisa < 0 then
      perform app.fail('over_settlement', format('This member is only owed %s', app.fmt_taka(greatest(v_bal, 0))));
    end if;
  end if;
  perform app.set_audit_context('Settlement recorded', v_group);
  insert into public.settlements (tour_id, from_member_id, to_member_id, amount_paisa, method, reference, notes, recorded_by, idempotency_key)
  values (p_tour, p_from_member, p_to_member, p_amount_paisa, p_method, nullif(btrim(p_reference), ''), nullif(btrim(p_notes), ''),
          auth.uid(), v_key)
  returning * into v;
  if p_from_member is not null then
    perform app.post_ledger(p_tour, v_group, 'settlement', 'member', p_from_member, p_amount_paisa, 'settlements', v.id, 'Settlement paid');
  else
    perform app.post_ledger(p_tour, v_group, 'settlement', 'fund', null, -p_amount_paisa, 'settlements', v.id, 'Settlement paid from fund');
  end if;
  if p_to_member is not null then
    perform app.post_ledger(p_tour, v_group, 'settlement', 'member', p_to_member, -p_amount_paisa, 'settlements', v.id, 'Settlement received');
  else
    perform app.post_ledger(p_tour, v_group, 'settlement', 'fund', null, p_amount_paisa, 'settlements', v.id, 'Settlement received by fund');
  end if;
  return v;
end $$;

create or replace function public.reverse_settlement(p_settlement uuid, p_reason text)
returns public.settlements language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.settlements; v_group uuid;
begin
  select * into v from public.settlements where id = p_settlement;
  if not found then perform app.fail('not_found', 'Settlement not found'); end if;
  perform app.require_role(v.tour_id, array['super_admin', 'treasurer']::public.app_role[]);
  if nullif(btrim(p_reason), '') is null then perform app.fail('reason_required', 'A reason is required'); end if;
  perform app.lock_tour(v.tour_id);
  perform app.assert_not_finalized(v.tour_id);
  select * into v from public.settlements where id = p_settlement for update;
  if v.status <> 'completed' then perform app.fail('invalid_state', 'Already reversed'); end if;
  v_group := app.reverse_source(v.tour_id, 'settlements', v.id, 'Reversal: ' || p_reason);
  perform app.set_audit_context(p_reason, v_group);
  update public.settlements set status = 'reversed', reversed_by = auth.uid(), reversed_at = now(), reversal_reason = p_reason
    where id = p_settlement returning * into v;
  return v;
end $$;

-- Suggested minimum-transfer plan (greedy: largest debtor pays largest creditor;
-- at most n-1 transfers). The group fund participates as the holder of cash.
create or replace function app.plan(p_tour uuid)
returns table (from_member_id uuid, from_name text, to_member_id uuid, to_name text, amount_paisa bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_ids uuid[] := '{}'; v_names text[] := '{}'; v_bal bigint[] := '{}'; v_fund bigint; rec record;
  i int; c int; d int; v_amt bigint; n int; guard int := 0;
begin
  for rec in select f.member_id, f.display_name, f.balance_paisa from app.member_figures(p_tour) f loop
    v_ids := v_ids || rec.member_id; v_names := v_names || rec.display_name; v_bal := v_bal || rec.balance_paisa;
  end loop;
  v_fund := app.fund_balance(p_tour);
  -- Fund holds cash it must hand out: it acts as a debtor of its balance.
  v_ids := v_ids || null::uuid; v_names := v_names || 'Group fund'::text; v_bal := v_bal || (-v_fund);
  n := array_length(v_ids, 1);
  loop
    guard := guard + 1; exit when guard > 100;
    c := null; d := null;
    for i in 1..n loop
      if v_bal[i] > 0 and (c is null or v_bal[i] > v_bal[c]) then c := i; end if;
      if v_bal[i] < 0 and (d is null or v_bal[i] < v_bal[d]) then d := i; end if;
    end loop;
    exit when c is null or d is null;
    v_amt := least(v_bal[c], -v_bal[d]);
    from_member_id := v_ids[d]; from_name := v_names[d]; to_member_id := v_ids[c]; to_name := v_names[c]; amount_paisa := v_amt;
    return next;
    v_bal[c] := v_bal[c] - v_amt; v_bal[d] := v_bal[d] + v_amt;
  end loop;
end $$;

create or replace function public.settlement_plan(p_tour uuid)
returns table (from_member_id uuid, from_name text, to_member_id uuid, to_name text, amount_paisa bigint)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.require_member(p_tour);
  return query select * from app.plan(p_tour);
end $$;

create or replace function public.publish_settlement(p_tour uuid, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_payload jsonb;
begin
  perform app.require_role(p_tour, array['super_admin', 'treasurer']::public.app_role[]);
  v_payload := jsonb_build_object(
    'summary', app.summary(p_tour),
    'members', (select jsonb_agg(jsonb_build_object('name', f.display_name, 'balance_paisa', f.balance_paisa,
                       'share_paisa', f.share_paisa, 'contributed_paisa', f.contributed_paisa)) from app.member_figures(p_tour) f),
    'plan', coalesce((select jsonb_agg(jsonb_build_object('from', p.from_name, 'to', p.to_name, 'amount_paisa', p.amount_paisa))
                      from app.plan(p_tour) p), '[]'::jsonb));
  perform app.enqueue_notification(p_tour, 'settlement:' || p_tour || ':' || p_idempotency_key, 'settlement', v_payload);
  return v_payload;
end $$;

-- =============================================================================
-- FINALISATION
-- =============================================================================
create or replace function app.guard_tour_status()
returns trigger language plpgsql as $$
begin
  if (old.status = 'finalized' or new.status = 'finalized') and old.status is distinct from new.status
     and coalesce(current_setting('app.allow_finalize', true), '') <> 'on' then
    raise exception 'Use finalize_tour / reopen_tour to change finalisation' using errcode = 'P0001', hint = 'forbidden';
  end if;
  if old.status = 'finalized' and new.status = 'finalized' and
     (new.default_contribution_paisa, new.active_scenario) is distinct from (old.default_contribution_paisa, old.active_scenario) then
    raise exception 'Tour finances are finalised and locked' using errcode = 'P0001', hint = 'tour_finalized';
  end if;
  return new;
end $$;
create trigger trg_tour_status before update on public.tours for each row execute function app.guard_tour_status();

create or replace function public.finalize_tour(p_tour uuid, p_reason text, p_force boolean default false)
returns public.tours language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.tours; v_open int; v_pending int;
begin
  perform app.require_role(p_tour, array['super_admin']::public.app_role[]);
  perform app.lock_tour(p_tour);
  select count(*) into v_open from app.member_figures(p_tour) where balance_paisa <> 0;
  select (select count(*) from public.payments where tour_id = p_tour and status = 'pending')
       + (select count(*) from public.expenses where tour_id = p_tour and status = 'pending') into v_pending;
  if not p_force and (v_open > 0 or app.fund_balance(p_tour) <> 0 or v_pending > 0) then
    perform app.fail('not_settled', format('%s member balance(s) are open, the fund holds %s and %s item(s) are pending. Settle first or force with a reason.',
      v_open, app.fmt_taka(app.fund_balance(p_tour)), v_pending));
  end if;
  if p_force and nullif(btrim(p_reason), '') is null then perform app.fail('reason_required', 'A reason is required to force finalisation'); end if;
  perform set_config('app.allow_finalize', 'on', true);
  perform app.set_audit_context(coalesce(p_reason, 'Tour finalised after settlement'));
  update public.tours set status = 'finalized', finalized_at = now(), finalized_by = auth.uid() where id = p_tour returning * into v;
  return v;
end $$;

create or replace function public.reopen_tour(p_tour uuid, p_reason text)
returns public.tours language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.tours;
begin
  perform app.require_role(p_tour, array['super_admin']::public.app_role[]);
  if nullif(btrim(p_reason), '') is null then perform app.fail('reason_required', 'A reason is required to reopen'); end if;
  perform set_config('app.allow_finalize', 'on', true);
  perform app.set_audit_context('Reopened: ' || p_reason);
  update public.tours set status = 'completed', finalized_at = null, finalized_by = null
    where id = p_tour and status = 'finalized' returning * into v;
  if not found then perform app.fail('invalid_state', 'Tour is not finalised'); end if;
  return v;
end $$;

-- Ledger integrity report (used by admins and tests).
create or replace function public.ledger_integrity(p_tour uuid)
returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_unbalanced int; v_fund bigint; v_members bigint; v_alloc_bad int;
begin
  perform app.require_member(p_tour);
  select count(*) into v_unbalanced from (
    select entry_group from public.financial_ledger where tour_id = p_tour group by entry_group
    having sum(amount_paisa) filter (where account = 'fund') is distinct from sum(amount_paisa) filter (where account = 'member')
       and not (coalesce(sum(amount_paisa) filter (where account = 'fund'), 0) = coalesce(sum(amount_paisa) filter (where account = 'member'), 0))) g;
  v_fund := app.fund_balance(p_tour);
  select coalesce(sum(amount_paisa), 0) into v_members from public.financial_ledger where tour_id = p_tour and account = 'member';
  select count(*) into v_alloc_bad from public.expenses e
    where e.tour_id = p_tour and e.amount_paisa <> (select coalesce(sum(share_paisa), 0) from public.expense_allocations a where a.expense_id = e.id);
  return jsonb_build_object('unbalanced_groups', v_unbalanced, 'fund_balance_paisa', v_fund,
    'sum_member_balances_paisa', v_members, 'balanced', v_unbalanced = 0 and v_fund = v_members and v_alloc_bad = 0,
    'allocation_mismatches', v_alloc_bad);
end $$;
