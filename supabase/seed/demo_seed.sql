-- =============================================================================
-- DEVELOPMENT / TESTING ONLY. Never run against the live project.
-- Creates a separate tour flagged is_demo (no notifications are sent for it)
-- with sample payments and expenses so the UI can be explored.
-- Usage (local):  psql "$DATABASE_URL" -v email="'you@example.com'" -f supabase/seed/demo_seed.sql
-- The account with that email must already exist (sign in once).
-- =============================================================================
select set_config('stm.demo_email', :email, false);
do $$
declare v_tour uuid; v_user uuid; m record; v_food uuid; v_acc uuid; v_joy uuid; v_pay uuid;
begin
  if exists (select 1 from public.tours where slug = 'demo-island') then raise notice 'demo exists'; return; end if;
  v_tour := app.create_tour('Demo Island Trip', 'demo-island', 'Sample data for testing', 'Saint Martin''s Island',
                            array['Al','Nusrat','Dhrubo','Pushpita','Joy','Samiha','Sumaiya','Dia']);
  update public.tours set is_demo = true, default_contribution_paisa = 500000,
    departure_at = now() + interval '9 days', return_at = now() + interval '12 days' where id = v_tour;
  select id into v_user from auth.users where lower(email) = lower(current_setting('stm.demo_email'));
  update public.tour_members set user_id = v_user where tour_id = v_tour and display_name = 'Al';
  insert into public.member_roles (tour_id, member_id, role) select v_tour, id, 'super_admin' from public.tour_members where tour_id = v_tour and display_name = 'Al';
  update public.budgets set estimated_paisa = 500000 where tour_id = v_tour;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  for m in select id, display_name from public.tour_members where tour_id = v_tour loop
    perform public.submit_payment(v_tour, m.id, case when m.display_name in ('Samiha','Dia') then 200000 else 500000 end, 'cash',
                                  now() - interval '3 days', null, null, 'demo', gen_random_uuid(), true);
  end loop;
  select id into v_food from public.expense_categories where tour_id = v_tour and name = 'Food and Drinks';
  select id into v_acc from public.expense_categories where tour_id = v_tour and name = 'Accommodation';
  select id into v_joy from public.tour_members where tour_id = v_tour and display_name = 'Joy';
  perform public.create_expense(v_tour, jsonb_build_object('title','Hotel booking','category_id',v_acc,'amount_paisa',1600000,'payment_source','group_fund','split_method','equal_all'), gen_random_uuid());
  perform public.create_expense(v_tour, jsonb_build_object('title','Seafood dinner','category_id',v_food,'amount_paisa',240000,'payment_source','member','paid_by_member_id',v_joy,'split_method','equal_all'), gen_random_uuid());
  raise notice 'Demo tour created: %', v_tour;
end $$;
