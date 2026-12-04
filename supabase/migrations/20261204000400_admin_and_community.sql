-- =============================================================================
-- Tour setup, onboarding, roles, members, polls, announcements, itinerary,
-- reminders, notification dispatch helpers, backup & restore
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Default expense categories (configurable afterwards)
-- ---------------------------------------------------------------------------
create or replace function app.seed_default_categories(p_tour uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_parent uuid; v_i int; v_j int; v_def jsonb := $j$[
    {"name":"Transportation","group":"transportation","icon":"bus","subs":["Dhaka to departure point","Bus tickets","Train tickets","Ship or ferry tickets","Return tickets","CNG or auto-rickshaw","Local transportation","Vehicle rental","Parking","Transportation booking advance","Other transportation"]},
    {"name":"Accommodation","group":"accommodation","icon":"bed-double","subs":["Hotel booking","Resort or cottage booking","Room rent","Booking advance","Remaining hotel payment","Extra bed charges","Accommodation service charges"]},
    {"name":"Food and Drinks","group":"food","icon":"utensils","recurring":true,"subs":["Breakfast","Lunch","Dinner","Snacks","Seafood","BBQ","Drinking water","Tea and coffee","Group meals","Other food"]},
    {"name":"Activities and Sightseeing","group":"activities","icon":"sailboat","subs":["Boat rides","Chera Dwip trip","Sightseeing","Bicycle rental","Guide charges","Photography","Beach activities","Entry fees","Other activities"]},
    {"name":"Shopping and Supplies","group":"shopping","icon":"shopping-bag","subs":["Group snacks","First-aid supplies","Tour essentials","Shared equipment","Group merchandise","Other supplies"]},
    {"name":"Miscellaneous","group":"miscellaneous","icon":"sparkles","subs":["Emergency expenses","Tips","Booking cancellation charges","Service charges","Refund adjustments","Unexpected expenses","Other expenses"]}
  ]$j$;
begin
  for v_i in 0 .. jsonb_array_length(v_def) - 1 loop
    insert into public.expense_categories (tour_id, name, budget_group, icon, is_recurring, sort_order)
    values (p_tour, v_def->v_i->>'name', (v_def->v_i->>'group')::public.budget_group, v_def->v_i->>'icon',
            coalesce((v_def->v_i->>'recurring')::boolean, false), v_i)
    on conflict do nothing returning id into v_parent;
    if v_parent is null then continue; end if;
    for v_j in 0 .. jsonb_array_length(v_def->v_i->'subs') - 1 loop
      insert into public.expense_categories (tour_id, parent_id, name, budget_group, sort_order)
      values (p_tour, v_parent, v_def->v_i->'subs'->>v_j, (v_def->v_i->>'group')::public.budget_group, v_j)
      on conflict do nothing;
    end loop;
  end loop;
  -- Subcategories may count against a different budget line (reports use the
  -- subcategory's group when one is chosen).
  update public.expense_categories set budget_group = 'ship'
  where tour_id = p_tour and name = 'Ship or ferry tickets';
  -- Emergency expenses count against the emergency reserve.
  update public.expense_categories set budget_group = 'emergency'
  where tour_id = p_tour and name = 'Emergency expenses';
end $$;

create or replace function app.seed_default_checklist(p_tour uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v text; i int := 0;
begin
  foreach v in array array['National ID','Travel tickets','Hotel booking confirmation','Phone charger','Power bank','Sunglasses',
                           'Sunscreen','Toiletries','Extra clothes','Sandals','Waterproof bag','Personal medicine','Emergency cash'] loop
    insert into public.checklist_items (tour_id, title, is_shared, sort_order) values (p_tour, v, false, i); i := i + 1;
  end loop;
  foreach v in array array['First-aid kit','Drinking water'] loop
    insert into public.checklist_items (tour_id, title, is_shared, sort_order) values (p_tour, v, true, i); i := i + 1;
  end loop;
end $$;

create or replace function app.initials_for(p_name text)
returns text language sql immutable as $$
  select upper(left(coalesce(nullif(string_agg(left(w, 1), '' order by o), ''), '?'), 2))
  from regexp_split_to_table(btrim(p_name), '\s+') with ordinality as t(w, o)
$$;

-- Creates a tour with members, categories and checklist. Used by the seed script
-- and (through create_tour below) by existing super admins for future tours.
create or replace function app.create_tour(p_name text, p_slug text, p_tagline text, p_destination text, p_member_names text[])
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tour uuid; v_name text; i int := 0;
  v_colors text[] := array['#14b8a6','#0ea5e9','#f59e0b','#ec4899','#22c55e','#8b5cf6','#f97316','#06b6d4','#84cc16','#e11d48'];
begin
  insert into public.tours (name, slug, tagline, destination) values (p_name, p_slug, p_tagline, p_destination) returning id into v_tour;
  foreach v_name in array p_member_names loop
    insert into public.tour_members (tour_id, display_name, initials, avatar_color, sort_order)
    values (v_tour, btrim(v_name), app.initials_for(v_name), v_colors[(i % array_length(v_colors, 1)) + 1], i);
    i := i + 1;
  end loop;
  perform app.seed_default_categories(v_tour);
  perform app.seed_default_checklist(v_tour);
  insert into public.budgets (tour_id, scenario, budget_group)
  select v_tour, s, g from unnest(enum_range(null::public.budget_scenario)) s, unnest(enum_range(null::public.budget_group)) g;
  return v_tour;
end $$;
revoke all on function app.create_tour(text, text, text, text, text[]) from public;

create or replace function public.create_tour(p_name text, p_slug text, p_tagline text, p_destination text,
                                              p_member_names text[], p_my_name text)
returns uuid language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_tour uuid; v_me uuid;
begin
  if auth.uid() is null then perform app.fail('not_authenticated', 'Sign in required'); end if;
  if not exists (select 1 from public.member_roles r join public.tour_members m on m.id = r.member_id
                 where m.user_id = auth.uid() and r.role = 'super_admin') then
    perform app.fail('forbidden', 'Only an existing super admin can create a new tour');
  end if;
  if not (p_my_name = any (p_member_names)) then perform app.fail('invalid_member', 'Include yourself in the member list'); end if;
  v_tour := app.create_tour(p_name, p_slug, p_tagline, p_destination, p_member_names);
  update public.tour_members set user_id = auth.uid() where tour_id = v_tour and display_name = btrim(p_my_name) returning id into v_me;
  insert into public.member_roles (tour_id, member_id, role, granted_by) values (v_tour, v_me, 'super_admin', auth.uid());
  return v_tour;
end $$;

-- ---------------------------------------------------------------------------
-- Secure bootstrap of the first super admin. Run ONLY from the Supabase SQL
-- editor (postgres role) after that person has signed in once:
--   select app.bootstrap_super_admin('st-martin-26', 'you@example.com', 'Al');
-- ---------------------------------------------------------------------------
create or replace function app.bootstrap_super_admin(p_tour_slug text, p_email text, p_member_name text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare v_tour uuid; v_user uuid; v_member uuid;
begin
  select id into v_tour from public.tours where slug = p_tour_slug;
  if v_tour is null then raise exception 'Tour % not found', p_tour_slug; end if;
  select id into v_user from auth.users where lower(email) = lower(btrim(p_email));
  if v_user is null then raise exception 'No account with email % — sign in to the app once first', p_email; end if;
  select id into v_member from public.tour_members where tour_id = v_tour and display_name = p_member_name;
  if v_member is null then raise exception 'Member % not found in tour', p_member_name; end if;
  if exists (select 1 from public.tour_members where tour_id = v_tour and user_id = v_user and id <> v_member) then
    raise exception 'That account is already linked to another member of this tour';
  end if;
  update public.tour_members set user_id = v_user where id = v_member;
  insert into public.member_roles (tour_id, member_id, role, granted_by) values (v_tour, v_member, 'super_admin', null)
  on conflict do nothing;
  return format('%s (%s) is now super admin of %s', p_member_name, p_email, p_tour_slug);
end $$;
revoke all on function app.bootstrap_super_admin(text, text, text) from public, authenticated;

-- ---------------------------------------------------------------------------
-- Invitations (one-time codes, only a SHA-256 hash is stored)
-- ---------------------------------------------------------------------------
create or replace function app.hash_code(p_code text)
returns text language sql immutable as $$
  select encode(extensions.digest(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'sha256'), 'hex')
$$;

create or replace function public.create_invite(p_member uuid)
returns text language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_tour uuid; v_code text := ''; v_alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; v_bytes bytea; i int;
begin
  select tour_id into v_tour from public.tour_members where id = p_member;
  if v_tour is null then perform app.fail('not_found', 'Member not found'); end if;
  perform app.require_role(v_tour, array['super_admin']::public.app_role[]);
  if exists (select 1 from public.tour_members where id = p_member and user_id is not null) then
    perform app.fail('already_linked', 'This member already has an account linked');
  end if;
  v_bytes := extensions.gen_random_bytes(10);
  for i in 0..9 loop
    v_code := v_code || substr(v_alpha, (get_byte(v_bytes, i) % 32) + 1, 1);
    if i = 4 then v_code := v_code || '-'; end if;
  end loop;
  update public.tour_invites set revoked_at = now() where member_id = p_member and redeemed_at is null and revoked_at is null;
  insert into public.tour_invites (tour_id, member_id, code_hash, created_by) values (v_tour, p_member, app.hash_code(v_code), auth.uid());
  return v_code;
end $$;

create or replace function public.redeem_invite(p_code text)
returns public.tour_members language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_inv public.tour_invites; v_member public.tour_members;
begin
  if auth.uid() is null then perform app.fail('not_authenticated', 'Sign in first'); end if;
  perform app.rate_limit('redeem_invite', 10, interval '1 hour');
  select * into v_inv from public.tour_invites where code_hash = app.hash_code(p_code) for update;
  if not found or v_inv.revoked_at is not null or v_inv.redeemed_at is not null or v_inv.expires_at < now() then
    perform app.fail('invalid_invite', 'This invite code is invalid, used or expired');
  end if;
  if exists (select 1 from public.tour_members where tour_id = v_inv.tour_id and user_id = auth.uid()) then
    perform app.fail('already_member', 'Your account is already linked to a member of this tour');
  end if;
  update public.tour_members set user_id = auth.uid() where id = v_inv.member_id and user_id is null returning * into v_member;
  if not found then perform app.fail('already_linked', 'This member profile is already claimed'); end if;
  update public.tour_invites set redeemed_at = now(), redeemed_by = auth.uid() where id = v_inv.id;
  return v_member;
end $$;

create or replace function public.unlink_member_account(p_member uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_tour uuid;
begin
  select tour_id into v_tour from public.tour_members where id = p_member;
  perform app.require_role(v_tour, array['super_admin']::public.app_role[]);
  if exists (select 1 from public.tour_members where id = p_member and user_id = auth.uid()) then
    perform app.fail('forbidden', 'You cannot unlink your own account');
  end if;
  perform app.set_audit_context(p_reason);
  delete from public.member_roles where member_id = p_member;
  update public.tour_members set user_id = null where id = p_member;
end $$;

-- ---------------------------------------------------------------------------
-- Roles & members
-- ---------------------------------------------------------------------------
create or replace function public.set_member_role(p_member uuid, p_role public.app_role, p_grant boolean)
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_tour uuid;
begin
  select tour_id into v_tour from public.tour_members where id = p_member;
  if v_tour is null then perform app.fail('not_found', 'Member not found'); end if;
  perform app.require_role(v_tour, array['super_admin']::public.app_role[]);
  if p_role = 'member' then perform app.fail('invalid_role', 'Everyone is a member; grant super_admin or treasurer'); end if;
  if p_grant then
    if not exists (select 1 from public.tour_members where id = p_member and user_id is not null) then
      perform app.fail('not_linked', 'The member must join with an invite before receiving a role');
    end if;
    insert into public.member_roles (tour_id, member_id, role, granted_by) values (v_tour, p_member, p_role, auth.uid())
    on conflict do nothing;
  else
    if p_role = 'super_admin' and (select count(*) from public.member_roles where tour_id = v_tour and role = 'super_admin') <= 1 then
      perform app.fail('last_admin', 'A tour must keep at least one super admin');
    end if;
    delete from public.member_roles where member_id = p_member and role = p_role;
  end if;
end $$;

create or replace function public.admin_upsert_member(
  p_tour uuid, p_member uuid, p_display_name text, p_participation public.participation_status default 'confirmed',
  p_avatar_color text default null, p_sort_order int default null)
returns public.tour_members language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v public.tour_members;
begin
  perform app.require_role(p_tour, array['super_admin']::public.app_role[]);
  if p_member is null then
    insert into public.tour_members (tour_id, display_name, initials, avatar_color, participation_status, sort_order)
    values (p_tour, btrim(p_display_name), app.initials_for(p_display_name), coalesce(p_avatar_color, '#14b8a6'), p_participation,
            coalesce(p_sort_order, (select coalesce(max(sort_order), 0) + 1 from public.tour_members where tour_id = p_tour)))
    returning * into v;
  else
    update public.tour_members set display_name = btrim(p_display_name), initials = app.initials_for(p_display_name),
      participation_status = p_participation, avatar_color = coalesce(p_avatar_color, avatar_color),
      sort_order = coalesce(p_sort_order, sort_order)
    where id = p_member and tour_id = p_tour returning * into v;
    if not found then perform app.fail('not_found', 'Member not found'); end if;
  end if;
  return v;
end $$;

create or replace function public.update_my_member(p_tour uuid, p_avatar_path text default null, p_bio text default null,
                                                   p_notification_prefs jsonb default null, p_clear_avatar boolean default false)
returns public.tour_members language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_me uuid; v public.tour_members;
begin
  v_me := app.require_member(p_tour);
  if p_avatar_path is not null and p_avatar_path not like p_tour::text || '/' || v_me::text || '/%' then
    perform app.fail('invalid_path', 'Avatar must be uploaded to your own folder');
  end if;
  if p_notification_prefs is not null and jsonb_typeof(p_notification_prefs) <> 'object' then
    perform app.fail('invalid_prefs', 'Invalid notification preferences');
  end if;
  update public.tour_members set
    avatar_path = case when p_clear_avatar then null else coalesce(p_avatar_path, avatar_path) end,
    bio = coalesce(p_bio, bio),
    notification_prefs = coalesce(p_notification_prefs, notification_prefs)
  where id = v_me returning * into v;
  return v;
end $$;

create or replace function public.set_contribution_target(p_tour uuid, p_member uuid, p_amount_paisa bigint, p_note text default null)
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.require_role(p_tour, array['super_admin', 'treasurer']::public.app_role[]);
  perform app.assert_not_finalized(p_tour);
  perform app.set_audit_context(coalesce(p_note, 'Contribution target changed'));
  if p_amount_paisa is null then
    delete from public.contribution_targets where tour_id = p_tour and member_id = p_member;
  else
    if p_amount_paisa < 0 then perform app.fail('invalid_amount', 'Target cannot be negative'); end if;
    insert into public.contribution_targets (tour_id, member_id, amount_paisa, note, updated_by)
    values (p_tour, p_member, p_amount_paisa, p_note, auth.uid())
    on conflict (tour_id, member_id) do update set amount_paisa = excluded.amount_paisa, note = excluded.note,
      updated_by = excluded.updated_by, updated_at = now();
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Polls
-- ---------------------------------------------------------------------------
create or replace function public.create_poll(p_tour uuid, p_question text, p_options text[], p_description text default null,
  p_multiple boolean default false, p_anonymous boolean default false, p_allow_change boolean default true,
  p_closes_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_me uuid; v_poll uuid; i int;
begin
  v_me := app.require_member(p_tour);
  if not app.is_finance_admin(p_tour) and not (select allow_member_polls from public.tour_settings where tour_id = p_tour) then
    perform app.fail('forbidden', 'Only admins can create polls');
  end if;
  perform app.rate_limit('create_poll', 10, interval '1 hour');
  if coalesce(array_length(p_options, 1), 0) < 2 or array_length(p_options, 1) > 12 then
    perform app.fail('invalid_options', 'Give between 2 and 12 options');
  end if;
  if p_closes_at is not null and p_closes_at <= now() then perform app.fail('invalid_deadline', 'Deadline must be in the future'); end if;
  insert into public.polls (tour_id, question, description, multiple_choice, is_anonymous, allow_vote_change, closes_at, created_by_member)
  values (p_tour, btrim(p_question), nullif(btrim(p_description), ''), p_multiple, p_anonymous, p_allow_change, p_closes_at, v_me)
  returning id into v_poll;
  for i in 1 .. array_length(p_options, 1) loop
    if nullif(btrim(p_options[i]), '') is not null then
      insert into public.poll_options (poll_id, label, sort_order) values (v_poll, btrim(p_options[i]), i);
    end if;
  end loop;
  return v_poll;
end $$;

create or replace function public.cast_vote(p_poll uuid, p_option_ids uuid[])
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_poll public.polls; v_me uuid; v_n int;
begin
  select * into v_poll from public.polls where id = p_poll;
  if not found then perform app.fail('not_found', 'Poll not found'); end if;
  v_me := app.require_member(v_poll.tour_id);
  if v_poll.closed_at is not null or (v_poll.closes_at is not null and v_poll.closes_at <= now()) then
    perform app.fail('poll_closed', 'Voting has closed');
  end if;
  v_n := (select count(distinct x) from unnest(coalesce(p_option_ids, '{}')) x);
  if v_n = 0 then perform app.fail('invalid_vote', 'Choose an option'); end if;
  if not v_poll.multiple_choice and v_n > 1 then perform app.fail('invalid_vote', 'Choose only one option'); end if;
  if (select count(*) from public.poll_options where poll_id = p_poll and id = any (p_option_ids)) <> v_n then
    perform app.fail('invalid_vote', 'Invalid option');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('vote:' || p_poll::text || v_me::text, 0));
  if exists (select 1 from public.poll_votes where poll_id = p_poll and member_id = v_me) then
    if not v_poll.allow_vote_change then perform app.fail('already_voted', 'You have already voted and changes are not allowed'); end if;
    delete from public.poll_votes where poll_id = p_poll and member_id = v_me;
  end if;
  insert into public.poll_votes (poll_id, option_id, member_id) select p_poll, x, v_me from (select distinct unnest(p_option_ids) x) s;
end $$;

create or replace function public.poll_results(p_poll uuid)
returns table (option_id uuid, label text, sort_order int, votes int, voters text[], my_vote boolean)
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_poll public.polls; v_me uuid;
begin
  select * into v_poll from public.polls where id = p_poll;
  if not found then perform app.fail('not_found', 'Poll not found'); end if;
  v_me := app.require_member(v_poll.tour_id);
  return query
    select o.id, o.label, o.sort_order, count(v.member_id)::int,
      case when v_poll.is_anonymous then null::text[]
           else coalesce(array_agg(m.display_name order by m.sort_order) filter (where m.id is not null), '{}') end,
      bool_or(v.member_id = v_me) is true
    from public.poll_options o
    left join public.poll_votes v on v.option_id = o.id
    left join public.tour_members m on m.id = v.member_id
    where o.poll_id = p_poll group by o.id order by o.sort_order;
end $$;

create or replace function public.close_poll(p_poll uuid)
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_poll public.polls;
begin
  select * into v_poll from public.polls where id = p_poll;
  if not found then perform app.fail('not_found', 'Poll not found'); end if;
  if app.current_member_id(v_poll.tour_id) is distinct from v_poll.created_by_member and not app.is_finance_admin(v_poll.tour_id) then
    perform app.fail('forbidden', 'Only the creator or an admin can close this poll');
  end if;
  update public.polls set closed_at = now() where id = p_poll and closed_at is null;
end $$;

-- ---------------------------------------------------------------------------
-- Notification triggers for non-financial events
-- ---------------------------------------------------------------------------
create or replace function app.on_announcement()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.notify then
    perform app.enqueue_notification(new.tour_id, 'announcement:' || new.id, 'announcement', jsonb_build_object(
      'announcement_id', new.id, 'title', new.title, 'body', left(new.body, 600), 'priority', new.priority,
      'author', (select display_name from public.tour_members where id = new.author_member_id)));
  end if;
  return new;
end $$;
create trigger trg_announcement_notify after insert on public.announcements for each row execute function app.on_announcement();

create or replace function app.on_itinerary_change()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (old.starts_at, old.location_name, old.is_cancelled, old.title) is distinct from
     (new.starts_at, new.location_name, new.is_cancelled, new.title) then
    perform app.enqueue_notification(new.tour_id,
      'schedule:' || new.id || ':' || md5(concat_ws('|', new.starts_at, new.location_name, new.is_cancelled, new.title)),
      'schedule_change', jsonb_build_object(
        'item_id', new.id, 'title', new.title, 'old_starts_at', old.starts_at, 'starts_at', new.starts_at,
        'location', new.location_name, 'maps_url', new.maps_url, 'cancelled', new.is_cancelled, 'timezone',
        (select timezone from public.tours where id = new.tour_id)));
  end if;
  return new;
end $$;
create trigger trg_itinerary_notify after update on public.itinerary_items for each row execute function app.on_itinerary_change();

create or replace function public.mark_announcement_read(p_announcement uuid)
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_tour uuid; v_me uuid;
begin
  select tour_id into v_tour from public.announcements where id = p_announcement;
  v_me := app.require_member(v_tour);
  insert into public.announcement_reads (announcement_id, member_id) values (p_announcement, v_me) on conflict do nothing;
end $$;

-- Payment deadline reminders (called by the scheduled dispatcher).
create or replace function app.enqueue_due_reminders()
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare t record; d int; v_count int := 0; v_due jsonb;
begin
  for t in select tr.*, s.reminder_days_before_due from public.tours tr join public.tour_settings s on s.tour_id = tr.id
           where tr.contribution_due_at is not null and tr.status in ('planning', 'active') and not tr.is_demo loop
    foreach d in array coalesce(t.reminder_days_before_due, '{}') loop
      if now() >= t.contribution_due_at - make_interval(days => d) and now() < t.contribution_due_at then
        select jsonb_agg(jsonb_build_object('member_id', f.member_id, 'name', f.display_name, 'outstanding_paisa', f.outstanding_paisa))
          into v_due from app.member_figures(t.id) f where f.outstanding_paisa > 0 and f.participation_status <> 'withdrawn';
        if v_due is not null then
          perform app.enqueue_notification(t.id, format('reminder:%s:%s:%s', t.id, t.contribution_due_at::date, d), 'payment_reminder',
            jsonb_build_object('due_at', t.contribution_due_at, 'days_left', d, 'members', v_due, 'timezone', t.timezone));
          v_count := v_count + 1;
        end if;
      end if;
    end loop;
  end loop;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- Dispatcher helpers (service_role only)
-- ---------------------------------------------------------------------------
create or replace function public.claim_notification_events(p_limit int default 20, p_lease_seconds int default 120)
returns setof public.notification_events language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return query
  update public.notification_events e
     set status = 'processing', locked_until = now() + make_interval(secs => p_lease_seconds), attempts = e.attempts + 1
   where e.id in (
     select id from public.notification_events
     where next_attempt_at <= now() and attempts < 6
       and (status in ('pending', 'failed') or (status = 'processing' and locked_until < now()))
     order by created_at limit p_limit
     for update skip locked)
  returning e.*;
end $$;

create or replace function public.finish_notification_event(p_event uuid, p_ok boolean, p_error text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.notification_events set
    status = case when p_ok then 'done'::public.notification_status else 'failed'::public.notification_status end,
    processed_at = case when p_ok then now() end,
    last_error = p_error, locked_until = null,
    next_attempt_at = case when p_ok then next_attempt_at else now() + make_interval(secs => least(3600, 30 * power(2, attempts)::int)) end
  where id = p_event;
end $$;

create or replace function public.run_scheduled_jobs()
returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_rem int;
begin
  v_rem := app.enqueue_due_reminders();
  -- Expire push subscriptions that keep failing.
  update public.push_subscriptions set disabled_at = now() where disabled_at is null and failure_count >= 5;
  return jsonb_build_object('reminders_enqueued', v_rem);
end $$;

revoke all on function public.claim_notification_events(int, int), public.finish_notification_event(uuid, boolean, text),
  public.run_scheduled_jobs() from public, anon, authenticated;
grant execute on function public.claim_notification_events(int, int), public.finish_notification_event(uuid, boolean, text),
  public.run_scheduled_jobs() to service_role;

-- Test message for admins verifying the Telegram / push setup.
create or replace function public.send_test_notification(p_tour uuid)
returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.require_role(p_tour, array['super_admin']::public.app_role[]);
  perform app.rate_limit('test_notification', 5, interval '10 minutes');
  insert into public.notification_events (tour_id, event_key, kind, payload)
  values (p_tour, 'test:' || gen_random_uuid(), 'test', jsonb_build_object('tour_name', (select name from public.tours where id = p_tour)));
end $$;

-- ---------------------------------------------------------------------------
-- Backup & restore
-- ---------------------------------------------------------------------------
create or replace function public.export_tour_backup(p_tour uuid)
returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.require_role(p_tour, array['super_admin', 'treasurer']::public.app_role[]);
  return jsonb_build_object(
    'format', 'st-martin-tour-backup', 'format_version', 1, 'exported_at', now(),
    'tour', (select to_jsonb(t) from public.tours t where id = p_tour),
    'tour_settings', (select to_jsonb(s) from public.tour_settings s where tour_id = p_tour),
    'tour_members', coalesce((select jsonb_agg(to_jsonb(m) - 'user_id' order by sort_order) from public.tour_members m where tour_id = p_tour), '[]'),
    'member_roles', coalesce((select jsonb_agg(to_jsonb(r) - 'granted_by') from public.member_roles r where tour_id = p_tour), '[]'),
    'contribution_targets', coalesce((select jsonb_agg(to_jsonb(c)) from public.contribution_targets c where tour_id = p_tour), '[]'),
    'expense_categories', coalesce((select jsonb_agg(to_jsonb(c) order by parent_id nulls first, sort_order) from public.expense_categories c where tour_id = p_tour), '[]'),
    'budgets', coalesce((select jsonb_agg(to_jsonb(b)) from public.budgets b where tour_id = p_tour), '[]'),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) order by created_at) from public.payments p where tour_id = p_tour), '[]'),
    'payment_verifications', coalesce((select jsonb_agg(to_jsonb(v) - 'id' order by v.id) from public.payment_verifications v
                                       join public.payments p on p.id = v.payment_id where p.tour_id = p_tour), '[]'),
    'bookings', coalesce((select jsonb_agg(to_jsonb(b) order by created_at) from public.bookings b where tour_id = p_tour), '[]'),
    'expenses', coalesce((select jsonb_agg(to_jsonb(e) order by created_at) from public.expenses e where tour_id = p_tour), '[]'),
    'expense_allocations', coalesce((select jsonb_agg(to_jsonb(a)) from public.expense_allocations a
                                     join public.expenses e on e.id = a.expense_id where e.tour_id = p_tour), '[]'),
    'disbursements', coalesce((select jsonb_agg(to_jsonb(d) order by created_at) from public.disbursements d where tour_id = p_tour), '[]'),
    'settlements', coalesce((select jsonb_agg(to_jsonb(s) order by created_at) from public.settlements s where tour_id = p_tour), '[]'),
    'financial_ledger', coalesce((select jsonb_agg(to_jsonb(l) - 'id' order by l.id) from public.financial_ledger l where tour_id = p_tour), '[]'),
    'itinerary_items', coalesce((select jsonb_agg(to_jsonb(i)) from public.itinerary_items i where tour_id = p_tour), '[]'),
    'checklist_items', coalesce((select jsonb_agg(to_jsonb(c)) from public.checklist_items c where tour_id = p_tour), '[]'),
    'announcements', coalesce((select jsonb_agg(to_jsonb(a)) from public.announcements a where tour_id = p_tour), '[]'),
    'balances', coalesce((select jsonb_object_agg(f.member_id, f.balance_paisa) from app.member_figures(p_tour) f), '{}'),
    'fund_balance_paisa', app.fund_balance(p_tour));
end $$;

-- Restores a backup into a NEW, finalised (read-only) tour so the original is
-- never overwritten. Every UUID is deterministically remapped. The caller is
-- linked to p_link_member_name and becomes super admin of the restored copy.
create or replace function public.import_tour_backup(p_backup jsonb, p_link_member_name text)
returns uuid language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_salt uuid := gen_random_uuid(); v_text text; v_old text; b jsonb; v_tour uuid; v_me uuid; v_bad int; k text;
begin
  if auth.uid() is null then perform app.fail('not_authenticated', 'Sign in required'); end if;
  if not exists (select 1 from public.member_roles r join public.tour_members m on m.id = r.member_id
                 where m.user_id = auth.uid() and r.role = 'super_admin') then
    perform app.fail('forbidden', 'Only a super admin can restore a backup');
  end if;
  if p_backup->>'format' is distinct from 'st-martin-tour-backup' or (p_backup->>'format_version')::int <> 1 then
    perform app.fail('invalid_backup', 'Not a supported ST. MARTIN backup file');
  end if;
  v_text := p_backup::text;
  for v_old in select distinct m[1] from regexp_matches(v_text, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') as m loop
    v_text := replace(v_text, v_old, md5(v_old || v_salt::text)::uuid::text);
  end loop;
  b := v_text::jsonb;
  v_tour := (b->'tour'->>'id')::uuid;

  insert into public.tours select * from jsonb_populate_record(null::public.tours,
    (b->'tour') || jsonb_build_object('slug', left((b->'tour'->>'slug'), 40) || '-r' || substr(md5(v_salt::text), 1, 8),
      'name', left((b->'tour'->>'name') || ' (restored)', 80), 'status', 'completed', 'finalized_at', null, 'finalized_by', null, 'is_demo', true));
  update public.tour_settings s set (telegram_enabled, push_enabled, budget_alert_thresholds, reminder_days_before_due,
      allow_member_expense_claims, allow_member_polls, memory_wall_enabled, memory_max_upload_kb, hero_image_url, meeting_point, emergency_info)
    = (select r.telegram_enabled, r.push_enabled, r.budget_alert_thresholds, r.reminder_days_before_due, r.allow_member_expense_claims,
              r.allow_member_polls, r.memory_wall_enabled, r.memory_max_upload_kb, r.hero_image_url, r.meeting_point, r.emergency_info
       from jsonb_populate_record(null::public.tour_settings, b->'tour_settings') r)
  where s.tour_id = v_tour;
  insert into public.tour_members select * from jsonb_populate_recordset(null::public.tour_members, b->'tour_members');
  insert into public.contribution_targets select * from jsonb_populate_recordset(null::public.contribution_targets, b->'contribution_targets');
  insert into public.expense_categories select * from jsonb_populate_recordset(null::public.expense_categories, b->'expense_categories') where parent_id is null;
  insert into public.expense_categories select * from jsonb_populate_recordset(null::public.expense_categories, b->'expense_categories') where parent_id is not null;
  insert into public.budgets select * from jsonb_populate_recordset(null::public.budgets, b->'budgets');
  insert into public.payments select * from jsonb_populate_recordset(null::public.payments, b->'payments');
  insert into public.payment_verifications (payment_id, action, actor, reason, created_at)
    select payment_id, action, actor, reason, created_at from jsonb_populate_recordset(null::public.payment_verifications, b->'payment_verifications');
  insert into public.bookings select * from jsonb_populate_recordset(null::public.bookings, b->'bookings');
  insert into public.expenses select * from jsonb_populate_recordset(null::public.expenses, b->'expenses') order by created_at;
  insert into public.expense_allocations select * from jsonb_populate_recordset(null::public.expense_allocations, b->'expense_allocations');
  insert into public.disbursements select * from jsonb_populate_recordset(null::public.disbursements, b->'disbursements');
  insert into public.settlements select * from jsonb_populate_recordset(null::public.settlements, b->'settlements');
  insert into public.financial_ledger (tour_id, entry_group, entry_type, account, member_id, amount_paisa, is_reversal, reverses_group,
                                       source_table, source_id, memo, created_by, created_at)
    select tour_id, entry_group, entry_type, account, member_id, amount_paisa, is_reversal, reverses_group, source_table, source_id,
           memo, created_by, created_at from jsonb_populate_recordset(null::public.financial_ledger, b->'financial_ledger');
  insert into public.itinerary_items select * from jsonb_populate_recordset(null::public.itinerary_items, b->'itinerary_items');
  insert into public.checklist_items select * from jsonb_populate_recordset(null::public.checklist_items, b->'checklist_items');
  insert into public.announcements select * from jsonb_populate_recordset(null::public.announcements, b->'announcements');

  -- Verify every member balance matches the exported checksum.
  select count(*) into v_bad from jsonb_each_text(b->'balances') e
    where app.member_balance(v_tour, e.key::uuid) <> e.value::bigint;
  if v_bad > 0 or app.fund_balance(v_tour) <> (b->>'fund_balance_paisa')::bigint then
    perform app.fail('restore_mismatch', 'Restored balances do not match the backup checksum; restore aborted');
  end if;

  update public.tour_members set user_id = auth.uid() where tour_id = v_tour and display_name = p_link_member_name returning id into v_me;
  if v_me is null then perform app.fail('invalid_member', 'Member name to link was not found in the backup'); end if;
  insert into public.member_roles (tour_id, member_id, role, granted_by) values (v_tour, v_me, 'super_admin', auth.uid());
  perform set_config('app.allow_finalize', 'on', true);
  perform app.set_audit_context('Restored from backup exported ' || coalesce(p_backup->>'exported_at', '?'));
  update public.tours set status = 'finalized', finalized_at = now(), finalized_by = auth.uid() where id = v_tour;
  return v_tour;
end $$;

-- Utility for the client: who am I in this tour?
create or replace function public.my_tours()
returns table (tour_id uuid, tour_name text, tour_slug text, member_id uuid, display_name text, roles public.app_role[])
language sql stable security definer set search_path = public, pg_temp as $$
  select t.id, t.name, t.slug, m.id, m.display_name,
         coalesce((select array_agg(r.role order by r.role) from public.member_roles r where r.member_id = m.id), '{}')
  from public.tour_members m join public.tours t on t.id = m.tour_id
  where m.user_id = auth.uid()
  order by t.created_at desc
$$;
