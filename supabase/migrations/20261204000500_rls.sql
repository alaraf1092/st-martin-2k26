-- =============================================================================
-- Row-Level Security. Financial tables are READ-ONLY through the API: every
-- write goes through the SECURITY DEFINER functions, which check roles,
-- lock the tour, validate and post balanced ledger entries atomically.
-- =============================================================================

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
revoke execute on function public.claim_notification_events(int, int), public.finish_notification_event(uuid, boolean, text),
  public.run_scheduled_jobs() from authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;

revoke all on all functions in schema app from public;
grant execute on all functions in schema app to authenticated, service_role;
revoke execute on function app.bootstrap_super_admin(text, text, text), app.create_tour(text, text, text, text, text[]) from authenticated, service_role;
revoke all on app.rate_limits from authenticated, anon;

-- Authenticated users may not write financial tables directly.
revoke insert, update, delete, truncate on public.payments, public.payment_verifications, public.expenses,
  public.expense_allocations, public.financial_ledger, public.disbursements, public.settlements,
  public.member_roles, public.tour_invites, public.contribution_targets, public.tour_members,
  public.notification_events, public.notification_deliveries, public.audit_logs, public.polls,
  public.poll_options, public.poll_votes, public.announcement_reads
from authenticated;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
create policy tours_select on public.tours for select to authenticated using (app.is_member(id));
create policy tours_update on public.tours for update to authenticated using (app.is_super_admin(id)) with check (app.is_super_admin(id));

create policy settings_select on public.tour_settings for select to authenticated using (app.is_member(tour_id));
create policy settings_update on public.tour_settings for update to authenticated using (app.is_super_admin(tour_id)) with check (app.is_super_admin(tour_id));

create policy profiles_own_select on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_own_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy members_select on public.tour_members for select to authenticated using (app.is_member(tour_id));
create policy roles_select on public.member_roles for select to authenticated using (app.is_member(tour_id));
create policy invites_select on public.tour_invites for select to authenticated using (app.is_super_admin(tour_id));
create policy targets_select on public.contribution_targets for select to authenticated using (app.is_member(tour_id));

create policy categories_select on public.expense_categories for select to authenticated using (app.is_member(tour_id));
create policy categories_insert on public.expense_categories for insert to authenticated with check (app.is_finance_admin(tour_id));
create policy categories_update on public.expense_categories for update to authenticated using (app.is_finance_admin(tour_id)) with check (app.is_finance_admin(tour_id));

create policy budgets_select on public.budgets for select to authenticated using (app.is_member(tour_id));
create policy budgets_insert on public.budgets for insert to authenticated with check (app.is_finance_admin(tour_id));
create policy budgets_update on public.budgets for update to authenticated using (app.is_finance_admin(tour_id)) with check (app.is_finance_admin(tour_id));

-- Payments: a member sees their own rows (incl. reference & proof); admins see all.
-- Everyone sees the sanitised payment_feed() for transparency.
create policy payments_select on public.payments for select to authenticated
  using (app.is_finance_admin(tour_id) or member_id = app.current_member_id(tour_id));
create policy pv_select on public.payment_verifications for select to authenticated
  using (exists (select 1 from public.payments p where p.id = payment_id));

create policy bookings_select on public.bookings for select to authenticated using (app.is_member(tour_id));
create policy bookings_insert on public.bookings for insert to authenticated with check (app.is_finance_admin(tour_id));
create policy bookings_update on public.bookings for update to authenticated using (app.is_finance_admin(tour_id)) with check (app.is_finance_admin(tour_id));
create policy bookings_delete on public.bookings for delete to authenticated using (app.is_finance_admin(tour_id));

create policy expenses_select on public.expenses for select to authenticated using (app.is_member(tour_id));
create policy alloc_select on public.expense_allocations for select to authenticated
  using (exists (select 1 from public.expenses e where e.id = expense_id));
create policy ledger_select on public.financial_ledger for select to authenticated using (app.is_member(tour_id));
create policy disb_select on public.disbursements for select to authenticated using (app.is_member(tour_id));
create policy settle_select on public.settlements for select to authenticated using (app.is_member(tour_id));

-- Receipts / documents metadata. Payment proofs are private to the payer + admins.
create policy receipts_select on public.receipts for select to authenticated using (
  app.is_member(tour_id) and (kind <> 'payment_proof' or app.is_finance_admin(tour_id) or member_id = app.current_member_id(tour_id)));
create policy receipts_insert on public.receipts for insert to authenticated with check (
  app.is_member(tour_id) and uploaded_by = auth.uid()
  and storage_path like tour_id::text || '/%'
  and (kind <> 'payment_proof' or (bucket = 'payment-proofs' and member_id = app.current_member_id(tour_id)))
  and (bucket <> 'documents' or app.is_finance_admin(tour_id)));
create policy receipts_delete on public.receipts for delete to authenticated using (
  app.is_finance_admin(tour_id) or (uploaded_by = auth.uid() and payment_id is null and expense_id is null));

create policy itin_select on public.itinerary_items for select to authenticated using (app.is_member(tour_id));
create policy itin_insert on public.itinerary_items for insert to authenticated with check (app.is_finance_admin(tour_id));
create policy itin_update on public.itinerary_items for update to authenticated using (app.is_finance_admin(tour_id)) with check (app.is_finance_admin(tour_id));
create policy itin_delete on public.itinerary_items for delete to authenticated using (app.is_finance_admin(tour_id));

create policy check_select on public.checklist_items for select to authenticated using (
  app.is_member(tour_id) and (owner_member_id is null or owner_member_id = app.current_member_id(tour_id) or app.is_finance_admin(tour_id)));
create policy check_insert on public.checklist_items for insert to authenticated with check (
  app.is_member(tour_id) and (
    (is_shared = false and owner_member_id = app.current_member_id(tour_id)) or app.is_finance_admin(tour_id)));
create policy check_update on public.checklist_items for update to authenticated
  using (app.is_finance_admin(tour_id) or owner_member_id = app.current_member_id(tour_id))
  with check (app.is_finance_admin(tour_id) or (owner_member_id = app.current_member_id(tour_id) and is_shared = false));
create policy check_delete on public.checklist_items for delete to authenticated
  using (app.is_finance_admin(tour_id) or owner_member_id = app.current_member_id(tour_id));

create policy progress_select on public.checklist_progress for select to authenticated
  using (exists (select 1 from public.checklist_items i where i.id = item_id));
create policy progress_insert on public.checklist_progress for insert to authenticated with check (
  exists (select 1 from public.checklist_items i where i.id = item_id and (
    member_id = app.current_member_id(i.tour_id) or app.is_finance_admin(i.tour_id))));
create policy progress_delete on public.checklist_progress for delete to authenticated using (
  exists (select 1 from public.checklist_items i where i.id = item_id and (
    member_id = app.current_member_id(i.tour_id) or app.is_finance_admin(i.tour_id))));

create policy polls_select on public.polls for select to authenticated using (app.is_member(tour_id));
create policy polls_delete on public.polls for delete to authenticated using (app.is_finance_admin(tour_id));
grant delete on public.polls to authenticated;
create policy options_select on public.poll_options for select to authenticated
  using (exists (select 1 from public.polls p where p.id = poll_id));
create policy votes_select on public.poll_votes for select to authenticated using (
  exists (select 1 from public.polls p where p.id = poll_id and (
    member_id = app.current_member_id(p.tour_id) or not p.is_anonymous)));

create policy ann_select on public.announcements for select to authenticated using (app.is_member(tour_id));
create policy ann_insert on public.announcements for insert to authenticated with check (
  app.is_finance_admin(tour_id) and author_member_id = app.current_member_id(tour_id));
create policy ann_update on public.announcements for update to authenticated using (app.is_finance_admin(tour_id)) with check (app.is_finance_admin(tour_id));
create policy ann_delete on public.announcements for delete to authenticated using (app.is_finance_admin(tour_id));
create policy reads_select on public.announcement_reads for select to authenticated
  using (exists (select 1 from public.announcements a where a.id = announcement_id));

create policy memories_select on public.memory_posts for select to authenticated using (app.is_member(tour_id));
create policy memories_insert on public.memory_posts for insert to authenticated with check (
  member_id = app.current_member_id(tour_id) and image_path like tour_id::text || '/' || member_id::text || '/%'
  and (select memory_wall_enabled from public.tour_settings s where s.tour_id = memory_posts.tour_id));
create policy memories_update on public.memory_posts for update to authenticated
  using (member_id = app.current_member_id(tour_id)) with check (member_id = app.current_member_id(tour_id));
create policy memories_delete on public.memory_posts for delete to authenticated
  using (member_id = app.current_member_id(tour_id) or app.is_finance_admin(tour_id));
create policy reactions_select on public.memory_reactions for select to authenticated
  using (exists (select 1 from public.memory_posts p where p.id = post_id));
create policy reactions_insert on public.memory_reactions for insert to authenticated with check (
  exists (select 1 from public.memory_posts p where p.id = post_id and member_id = app.current_member_id(p.tour_id)));
create policy reactions_delete on public.memory_reactions for delete to authenticated using (
  exists (select 1 from public.memory_posts p where p.id = post_id and member_id = app.current_member_id(p.tour_id)));

create policy events_select on public.notification_events for select to authenticated using (app.is_finance_admin(tour_id));
create policy deliveries_select on public.notification_deliveries for select to authenticated
  using (exists (select 1 from public.notification_events e where e.id = event_id));

create policy push_select on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy push_insert on public.push_subscriptions for insert to authenticated with check (
  user_id = auth.uid() and member_id = app.current_member_id(tour_id));
create policy push_update on public.push_subscriptions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and member_id = app.current_member_id(tour_id));
create policy push_delete on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());

create policy audit_select on public.audit_logs for select to authenticated using (app.is_finance_admin(tour_id));
