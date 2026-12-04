-- =============================================================================
-- Helper functions, integrity triggers, audit logging
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Identity helpers (SECURITY DEFINER so RLS policies can call them without
-- recursive policy evaluation). All read-only.
-- ---------------------------------------------------------------------------
create or replace function app.current_member_id(p_tour uuid)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select m.id from public.tour_members m
  where m.tour_id = p_tour and m.user_id = auth.uid()
$$;

create or replace function app.is_member(p_tour uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.tour_members m where m.tour_id = p_tour and m.user_id = auth.uid())
$$;

create or replace function app.has_role(p_tour uuid, p_roles public.app_role[])
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.member_roles r
    join public.tour_members m on m.id = r.member_id
    where r.tour_id = p_tour and m.user_id = auth.uid() and r.role = any (p_roles)
  )
$$;

create or replace function app.is_finance_admin(p_tour uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select app.has_role(p_tour, array['super_admin', 'treasurer']::public.app_role[])
$$;

create or replace function app.is_super_admin(p_tour uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select app.has_role(p_tour, array['super_admin']::public.app_role[])
$$;

grant execute on function app.current_member_id(uuid), app.is_member(uuid), app.has_role(uuid, public.app_role[]),
  app.is_finance_admin(uuid), app.is_super_admin(uuid) to authenticated, service_role;

-- Raise a uniform, client-friendly error.
create or replace function app.fail(p_code text, p_message text)
returns void language plpgsql as $$
begin
  raise exception using errcode = 'P0001', message = p_message, hint = p_code;
end $$;

create or replace function app.require_member(p_tour uuid)
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  if auth.uid() is null then perform app.fail('not_authenticated', 'Sign in required'); end if;
  v := app.current_member_id(p_tour);
  if v is null then perform app.fail('forbidden', 'You are not a member of this tour'); end if;
  return v;
end $$;

create or replace function app.require_role(p_tour uuid, p_roles public.app_role[])
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  v := app.require_member(p_tour);
  if not app.has_role(p_tour, p_roles) then
    perform app.fail('forbidden', 'You do not have permission for this action');
  end if;
  return v;
end $$;

-- Serialise all money-moving operations of one tour (prevents lost updates and
-- overdrawing the fund under concurrency). Released at transaction end.
create or replace function app.lock_tour(p_tour uuid)
returns void language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('tour-finance:' || p_tour::text, 0));
end $$;

create or replace function app.assert_not_finalized(p_tour uuid)
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.tours where id = p_tour and status = 'finalized') then
    perform app.fail('tour_finalized', 'Tour finances are finalised and locked. A super admin must reopen them first.');
  end if;
end $$;

-- Context passed from RPCs to the audit trigger.
create or replace function app.set_audit_context(p_reason text, p_entry_group uuid default null)
returns void language plpgsql as $$
begin
  perform set_config('app.change_reason', coalesce(p_reason, ''), true);
  perform set_config('app.entry_group', coalesce(p_entry_group::text, ''), true);
end $$;

-- Simple fixed-window rate limiter.
create or replace function app.rate_limit(p_action text, p_max int, p_window interval)
returns void language plpgsql security definer set search_path = app, public, pg_temp as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / extract(epoch from p_window)) * extract(epoch from p_window));
  v_hits int;
begin
  if auth.uid() is null then return; end if;
  insert into app.rate_limits (user_id, action, window_start, hits) values (auth.uid(), p_action, v_window, 1)
  on conflict (user_id, action, window_start) do update set hits = app.rate_limits.hits + 1
  returning hits into v_hits;
  if v_hits > p_max then
    perform app.fail('rate_limited', 'Too many requests. Please wait a moment and try again.');
  end if;
  delete from app.rate_limits where window_start < now() - interval '1 day';
end $$;

-- Money formatting for notification texts: 2400000 paisa -> '৳24,000' (paisa shown only if non-zero)
create or replace function app.fmt_taka(p_paisa bigint)
returns text language sql immutable as $$
  select case when p_paisa < 0 then '-' else '' end || '৳' ||
         to_char(abs(p_paisa) / 100, 'FM999,999,999,990') ||
         case when abs(p_paisa) % 100 <> 0 then '.' || lpad((abs(p_paisa) % 100)::text, 2, '0') else '' end
$$;

-- ---------------------------------------------------------------------------
-- Generic triggers
-- ---------------------------------------------------------------------------
create or replace function app.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['tours','tour_settings','tour_members','payments','expenses','bookings','itinerary_items','announcements'] loop
    execute format('create trigger trg_touch before update on public.%I for each row execute function app.touch_updated_at()', t);
  end loop;
end $$;

-- New auth user -> profile row.
create or replace function app.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email) on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- New tour -> settings row.
create or replace function app.handle_new_tour()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.tour_settings (tour_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger trg_tour_settings after insert on public.tours
  for each row execute function app.handle_new_tour();

-- ---------------------------------------------------------------------------
-- Ledger integrity
-- ---------------------------------------------------------------------------
create or replace function app.ledger_immutable()
returns trigger language plpgsql as $$
begin
  raise exception 'financial_ledger is append-only; post a reversal instead' using errcode = 'P0001', hint = 'ledger_immutable';
end $$;
create trigger trg_ledger_no_update before update or delete on public.financial_ledger
  for each row execute function app.ledger_immutable();

create or replace function app.ledger_guard_insert()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.tours where id = new.tour_id and status = 'finalized') then
    raise exception 'Tour finances are finalised and locked' using errcode = 'P0001', hint = 'tour_finalized';
  end if;
  if new.member_id is not null and not exists (
       select 1 from public.tour_members where id = new.member_id and tour_id = new.tour_id) then
    raise exception 'Ledger member does not belong to tour' using errcode = 'P0001', hint = 'invalid_member';
  end if;
  return new;
end $$;
create trigger trg_ledger_guard before insert on public.financial_ledger
  for each row execute function app.ledger_guard_insert();

-- Deferred check: every entry group must balance (Σ fund = Σ member).
create or replace function app.ledger_check_balanced()
returns trigger language plpgsql as $$
declare v_fund bigint; v_member bigint;
begin
  select coalesce(sum(amount_paisa) filter (where account = 'fund'), 0),
         coalesce(sum(amount_paisa) filter (where account = 'member'), 0)
    into v_fund, v_member
  from public.financial_ledger where entry_group = new.entry_group;
  if v_fund <> v_member then
    raise exception 'Unbalanced ledger group % (fund %, members %)', new.entry_group, v_fund, v_member
      using errcode = 'P0001', hint = 'ledger_unbalanced';
  end if;
  return null;
end $$;
create constraint trigger trg_ledger_balanced after insert on public.financial_ledger
  deferrable initially deferred for each row execute function app.ledger_check_balanced();

-- Allocations must always add up exactly to the expense amount.
create or replace function app.allocations_check_sum()
returns trigger language plpgsql as $$
declare v_expense uuid := coalesce(new.expense_id, old.expense_id); v_amount bigint; v_sum bigint;
begin
  select amount_paisa into v_amount from public.expenses where id = v_expense;
  if v_amount is null then return null; end if; -- expense deleted (cascade)
  select coalesce(sum(share_paisa), 0) into v_sum from public.expense_allocations where expense_id = v_expense;
  if v_sum <> v_amount then
    raise exception 'Allocations (%) do not add up to expense amount (%)', v_sum, v_amount
      using errcode = 'P0001', hint = 'allocation_mismatch';
  end if;
  return null;
end $$;
create constraint trigger trg_alloc_sum after insert or update or delete on public.expense_allocations
  deferrable initially deferred for each row execute function app.allocations_check_sum();

-- Confirmed financial records cannot be silently rewritten. Only the explicit
-- status transitions performed by the RPCs are allowed.
create or replace function app.guard_financial_update()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if tg_table_name = 'payments' and old.status::text in ('pending', 'rejected') then return old; end if;
    if tg_table_name = 'expenses' and old.status::text in ('planned', 'pending', 'rejected') then return old; end if;
    raise exception 'Confirmed financial records cannot be deleted; reverse them instead'
      using errcode = 'P0001', hint = 'immutable_record';
  end if;
  if tg_table_name = 'payments' then
    if old.status in ('confirmed', 'reversed', 'rejected') and
       (new.amount_paisa, new.member_id, new.method, new.paid_at) is distinct from (old.amount_paisa, old.member_id, old.method, old.paid_at) then
      raise exception 'Settled payment details cannot be changed' using errcode = 'P0001', hint = 'immutable_record';
    end if;
    if old.status = 'reversed' and new.status <> 'reversed' then
      raise exception 'Reversed payments are final' using errcode = 'P0001', hint = 'immutable_record';
    end if;
  elsif tg_table_name = 'expenses' then
    if old.status in ('approved', 'reversed') and
       (new.amount_paisa, new.payment_source, new.paid_by_member_id, new.split_method) is distinct from
       (old.amount_paisa, old.payment_source, old.paid_by_member_id, old.split_method) then
      raise exception 'Approved expense amounts cannot be changed; use a correction' using errcode = 'P0001', hint = 'immutable_record';
    end if;
    if old.status = 'reversed' and new.status <> 'reversed' then
      raise exception 'Reversed expenses are final' using errcode = 'P0001', hint = 'immutable_record';
    end if;
  elsif tg_table_name in ('disbursements', 'settlements') then
    if (new.amount_paisa, new.status) is distinct from (old.amount_paisa, old.status) and
       not (old.status = 'completed' and new.status = 'reversed' and new.amount_paisa = old.amount_paisa) then
      raise exception 'Only reversal is allowed on completed transfers' using errcode = 'P0001', hint = 'immutable_record';
    end if;
  end if;
  return new;
end $$;
create trigger trg_guard_payments before update or delete on public.payments for each row execute function app.guard_financial_update();
create trigger trg_guard_expenses before update or delete on public.expenses for each row execute function app.guard_financial_update();
create trigger trg_guard_disb before update or delete on public.disbursements for each row execute function app.guard_financial_update();
create trigger trg_guard_settle before update or delete on public.settlements for each row execute function app.guard_financial_update();

-- ---------------------------------------------------------------------------
-- Audit trigger: who / when / old / new / reason / transaction id
-- ---------------------------------------------------------------------------
create or replace function app.audit_row()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_reason text := nullif(current_setting('app.change_reason', true), '');
  v_group text := nullif(current_setting('app.entry_group', true), '');
  v_tour uuid;
begin
  if tg_op = 'UPDATE' and v_old = v_new then return new; end if;
  v_tour := case when tg_table_name = 'tours' then (v_row->>'id')::uuid else (v_row->>'tour_id')::uuid end;
  if v_tour is null and tg_table_name = 'expense_allocations' then
    select tour_id into v_tour from public.expenses where id = (v_row->>'expense_id')::uuid;
  end if;
  insert into public.audit_logs (tour_id, actor_user, action, table_name, record_id, old_value, new_value, reason, entry_group)
  values (v_tour, auth.uid(), lower(tg_op), tg_table_name,
          coalesce(v_row->>'id', v_row->>'member_id', v_row->>'expense_id'),
          v_old, v_new, v_reason, v_group::uuid);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['tours','tour_settings','tour_members','member_roles','contribution_targets','budgets',
                           'payments','expenses','expense_allocations','disbursements','settlements','bookings'] loop
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function app.audit_row()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Notification outbox
-- ---------------------------------------------------------------------------
create or replace function app.enqueue_notification(p_tour uuid, p_key text, p_kind text, p_payload jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.tours where id = p_tour and is_demo) then return; end if;
  insert into public.notification_events (tour_id, event_key, kind, payload)
  values (p_tour, p_key, p_kind, p_payload || jsonb_build_object('tour_name', (select name from public.tours where id = p_tour)))
  on conflict (event_key) do nothing;
end $$;
