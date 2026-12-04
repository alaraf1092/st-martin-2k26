-- =============================================================================
-- Seed the ST. MARTIN '26 tour and its eight members (display names only).
-- No emails, phone numbers, passwords or financial records are seeded.
-- Accounts are linked later through invite codes; the first super admin is
-- bootstrapped from the SQL editor (see SETUP_GUIDE.md).
-- =============================================================================
do $$
declare v_tour uuid;
begin
  if not exists (select 1 from public.tours where slug = 'st-martin-26') then
    v_tour := app.create_tour(
      'ST. MARTIN ''26', 'st-martin-26', '8 Friends. One Island. Endless Memories.', 'Saint Martin''s Island, Bangladesh',
      array['Al', 'Nusrat', 'Dhrubo', 'Pushpita', 'Joy', 'Samiha', 'Sumaiya', 'Dia']);
  end if;
end $$;
