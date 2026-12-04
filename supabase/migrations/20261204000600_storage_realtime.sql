-- =============================================================================
-- Private storage buckets (served only through short-lived signed URLs) and
-- Realtime publication.
-- Object path convention: <tour_id>/<member_id>/<random>.<ext>
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars',        'avatars',        false, 2097152,  array['image/jpeg', 'image/png', 'image/webp']),
  ('payment-proofs', 'payment-proofs', false, 5242880,  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('receipts',       'receipts',       false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('documents',      'documents',      false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('memories',       'memories',       false, 5242880,  array['image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function app.path_tour(p_name text)
returns uuid language plpgsql immutable as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when others then return null;
end $$;

create or replace function app.path_member(p_name text)
returns uuid language plpgsql immutable as $$
begin
  return split_part(p_name, '/', 2)::uuid;
exception when others then return null;
end $$;
grant execute on function app.path_tour(text), app.path_member(text) to authenticated;

-- READ
create policy "st read avatars receipts documents memories" on storage.objects for select to authenticated
  using (bucket_id in ('avatars', 'receipts', 'documents', 'memories') and app.is_member(app.path_tour(name)));
create policy "st read payment proofs" on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and (
    app.is_finance_admin(app.path_tour(name)) or app.path_member(name) = app.current_member_id(app.path_tour(name))));

-- WRITE (own folder only; documents are admin-only)
create policy "st upload own folder" on storage.objects for insert to authenticated with check (
  bucket_id in ('avatars', 'payment-proofs', 'receipts', 'memories')
  and app.path_member(name) = app.current_member_id(app.path_tour(name)));
create policy "st upload documents" on storage.objects for insert to authenticated with check (
  bucket_id = 'documents' and app.is_finance_admin(app.path_tour(name)));
create policy "st update own avatar" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and app.path_member(name) = app.current_member_id(app.path_tour(name)))
  with check (bucket_id = 'avatars' and app.path_member(name) = app.current_member_id(app.path_tour(name)));

-- DELETE: own avatars/memories; admins may remove documents and memories.
-- Payment proofs and receipts are never deleted through the API (audit trail).
create policy "st delete" on storage.objects for delete to authenticated using (
  (bucket_id in ('avatars', 'memories') and app.path_member(name) = app.current_member_id(app.path_tour(name)))
  or (bucket_id in ('documents', 'memories') and app.is_finance_admin(app.path_tour(name))));

-- Realtime (postgres_changes respects RLS)
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['tours','tour_settings','tour_members','member_roles','payments','expenses','financial_ledger',
                           'disbursements','settlements','budgets','bookings','receipts','itinerary_items','checklist_items',
                           'checklist_progress','polls','poll_votes','announcements','announcement_reads','memory_posts',
                           'memory_reactions','contribution_targets'] loop
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;
