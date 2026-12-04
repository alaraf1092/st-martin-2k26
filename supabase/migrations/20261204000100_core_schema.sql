-- =============================================================================
-- ST. MARTIN '26 — core schema
-- All money is stored as BIGINT paisa (1 BDT = 100 paisa). No floats anywhere.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists app;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
create type public.app_role             as enum ('super_admin', 'treasurer', 'member');
create type public.participation_status as enum ('confirmed', 'tentative', 'withdrawn');
create type public.tour_status          as enum ('planning', 'active', 'completed', 'finalized');
create type public.payment_method       as enum ('bkash', 'nagad', 'rocket', 'cash', 'bank_transfer', 'other');
create type public.payment_status       as enum ('pending', 'confirmed', 'rejected', 'reversed');
create type public.expense_status       as enum ('planned', 'pending', 'approved', 'rejected', 'reversed');
create type public.payment_source       as enum ('group_fund', 'member');
create type public.split_method         as enum ('equal_all', 'equal_selected', 'custom_amount', 'percentage', 'personal');
create type public.budget_group         as enum ('transportation', 'ship', 'accommodation', 'food', 'activities', 'shopping', 'emergency', 'miscellaneous');
create type public.budget_scenario      as enum ('budget', 'standard', 'premium');
create type public.ledger_account       as enum ('fund', 'member');
create type public.ledger_entry_type    as enum ('contribution', 'expense_fund', 'expense_share', 'member_fronted', 'reimbursement', 'refund', 'settlement');
create type public.disbursement_kind    as enum ('reimbursement', 'refund');
create type public.record_status        as enum ('completed', 'reversed');
create type public.booking_kind         as enum ('bus', 'train', 'ship', 'hotel', 'activity', 'other');
create type public.booking_status       as enum ('planned', 'reserved', 'confirmed', 'cancelled');
create type public.booking_payment      as enum ('unpaid', 'advance_paid', 'paid', 'refunded');
create type public.receipt_kind         as enum ('payment_proof', 'expense_receipt', 'hotel_receipt', 'ticket', 'invoice', 'document', 'other');
create type public.announcement_priority as enum ('normal', 'high', 'urgent');
create type public.itinerary_kind       as enum ('departure', 'meeting', 'bus', 'ship', 'check_in', 'check_out', 'sightseeing', 'meal', 'beach', 'chera_dwip', 'return', 'reminder', 'other');
create type public.notification_status  as enum ('pending', 'processing', 'done', 'failed');
create type public.delivery_status      as enum ('pending', 'sent', 'failed', 'skipped');
create type public.delivery_channel     as enum ('telegram', 'push');

-- ---------------------------------------------------------------------------
-- Tours (the app is reusable: every row below is scoped to a tour)
-- ---------------------------------------------------------------------------
create table public.tours (
  id                          uuid primary key default gen_random_uuid(),
  name                        text not null check (char_length(btrim(name)) between 1 and 80),
  slug                        text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  tagline                     text check (char_length(tagline) <= 160),
  destination                 text check (char_length(destination) <= 120),
  currency                    text not null default 'BDT' check (currency = 'BDT'),
  timezone                    text not null default 'Asia/Dhaka',
  departure_at                timestamptz,
  return_at                   timestamptz,
  status                      public.tour_status not null default 'planning',
  default_contribution_paisa  bigint not null default 0 check (default_contribution_paisa >= 0),
  contribution_due_at         timestamptz,
  active_scenario             public.budget_scenario not null default 'standard',
  is_demo                     boolean not null default false,
  finalized_at                timestamptz,
  finalized_by                uuid,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now(),
  check (return_at is null or departure_at is null or return_at > departure_at)
);

create table public.tour_settings (
  tour_id                   uuid primary key references public.tours(id) on delete cascade,
  telegram_enabled          boolean not null default true,
  push_enabled              boolean not null default true,
  budget_alert_thresholds   int[]   not null default '{80,90,100}',
  reminder_days_before_due  int[]   not null default '{7,3,1}',
  allow_member_expense_claims boolean not null default true,
  allow_member_polls        boolean not null default true,
  memory_wall_enabled       boolean not null default true,
  memory_max_upload_kb      int     not null default 600 check (memory_max_upload_kb between 100 and 5000),
  hero_image_url            text,
  meeting_point             text,
  emergency_info            text check (char_length(emergency_info) <= 4000),
  updated_at                timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  locale      text not null default 'en' check (locale in ('en', 'bn')),
  theme       text not null default 'system' check (theme in ('system', 'light', 'dark')),
  created_at  timestamptz not null default now()
);

create table public.tour_members (
  id                    uuid primary key default gen_random_uuid(),
  tour_id               uuid not null references public.tours(id) on delete cascade,
  user_id               uuid references auth.users(id) on delete set null,
  display_name          text not null check (char_length(btrim(display_name)) between 1 and 40),
  initials              text not null check (char_length(initials) between 1 and 3),
  avatar_color          text not null default '#14b8a6' check (avatar_color ~ '^#[0-9a-fA-F]{6}$'),
  avatar_path           text,
  bio                   text check (char_length(bio) <= 280),
  participation_status  public.participation_status not null default 'confirmed',
  sort_order            int not null default 0,
  notification_prefs    jsonb not null default
    '{"telegram": true, "push": true, "kinds": {"payment_confirmed": true, "expense_approved": true, "payment_reminder": true, "announcement": true, "schedule_change": true, "settlement": true}}'::jsonb,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (tour_id, user_id),
  unique (tour_id, display_name)
);
create index on public.tour_members (user_id);

-- Elevated roles only. Every linked tour member is implicitly a 'member'.
create table public.member_roles (
  tour_id     uuid not null references public.tours(id) on delete cascade,
  member_id   uuid not null references public.tour_members(id) on delete cascade,
  role        public.app_role not null check (role in ('super_admin', 'treasurer')),
  granted_by  uuid,
  granted_at  timestamptz not null default now(),
  primary key (member_id, role)
);
create index on public.member_roles (tour_id);

create table public.tour_invites (
  id           uuid primary key default gen_random_uuid(),
  tour_id      uuid not null references public.tours(id) on delete cascade,
  member_id    uuid not null references public.tour_members(id) on delete cascade,
  code_hash    text not null unique,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '14 days',
  redeemed_at  timestamptz,
  redeemed_by  uuid,
  revoked_at   timestamptz
);

create table public.contribution_targets (
  tour_id       uuid not null references public.tours(id) on delete cascade,
  member_id     uuid not null references public.tour_members(id) on delete cascade,
  amount_paisa  bigint not null check (amount_paisa >= 0),
  note          text check (char_length(note) <= 200),
  updated_by    uuid,
  updated_at    timestamptz not null default now(),
  primary key (tour_id, member_id)
);

-- ---------------------------------------------------------------------------
-- Categories & budgets
-- ---------------------------------------------------------------------------
create table public.expense_categories (
  id            uuid primary key default gen_random_uuid(),
  tour_id       uuid not null references public.tours(id) on delete cascade,
  parent_id     uuid references public.expense_categories(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 60),
  budget_group  public.budget_group not null,
  icon          text,
  is_recurring  boolean not null default false,
  is_active     boolean not null default true,
  sort_order    int not null default 0,
  unique (tour_id, parent_id, name)
);
create index on public.expense_categories (tour_id, parent_id);

create table public.budgets (
  tour_id          uuid not null references public.tours(id) on delete cascade,
  scenario         public.budget_scenario not null,
  budget_group     public.budget_group not null,
  estimated_paisa  bigint not null default 0 check (estimated_paisa >= 0),
  notes            text,
  updated_by       uuid,
  updated_at       timestamptz not null default now(),
  primary key (tour_id, scenario, budget_group)
);

-- ---------------------------------------------------------------------------
-- Contributions (money paid INTO the group fund)
-- ---------------------------------------------------------------------------
create table public.payments (
  id                 uuid primary key default gen_random_uuid(),
  tour_id            uuid not null references public.tours(id) on delete cascade,
  member_id          uuid not null references public.tour_members(id),
  amount_paisa       bigint not null check (amount_paisa > 0 and amount_paisa <= 100000000),
  paid_at            timestamptz not null default now(),
  method             public.payment_method not null,
  transaction_ref    text check (char_length(transaction_ref) <= 80),
  proof_path         text,
  notes              text check (char_length(notes) <= 500),
  status             public.payment_status not null default 'pending',
  submitted_by       uuid,
  verified_by        uuid,
  verified_at        timestamptz,
  rejection_reason   text,
  reversed_by        uuid,
  reversed_at        timestamptz,
  reversal_reason    text,
  idempotency_key    uuid not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tour_id, idempotency_key)
);
create index on public.payments (tour_id, status);
create index on public.payments (member_id);
-- Duplicate prevention: the same transaction reference cannot be live twice.
create unique index payments_live_ref_uniq
  on public.payments (tour_id, method, lower(btrim(transaction_ref)))
  where transaction_ref is not null and btrim(transaction_ref) <> '' and status in ('pending', 'confirmed');

create table public.payment_verifications (
  id          bigint generated always as identity primary key,
  payment_id  uuid not null references public.payments(id) on delete cascade,
  action      text not null check (action in ('submitted', 'confirmed', 'rejected', 'reversed')),
  actor       uuid,
  reason      text,
  created_at  timestamptz not null default now()
);
create index on public.payment_verifications (payment_id);

-- ---------------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------------
create table public.bookings (
  id                     uuid primary key default gen_random_uuid(),
  tour_id                uuid not null references public.tours(id) on delete cascade,
  kind                   public.booking_kind not null,
  title                  text not null check (char_length(btrim(title)) between 1 and 120),
  provider               text,
  booking_ref            text,
  status                 public.booking_status not null default 'planned',
  payment_status         public.booking_payment not null default 'unpaid',
  total_paisa            bigint check (total_paisa >= 0),
  advance_paisa          bigint check (advance_paisa >= 0),
  starts_at              timestamptz,
  ends_at                timestamptz,
  responsible_member_id  uuid references public.tour_members(id),
  notes                  text,
  created_by             uuid,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index on public.bookings (tour_id);

create table public.expenses (
  id                 uuid primary key default gen_random_uuid(),
  tour_id            uuid not null references public.tours(id) on delete cascade,
  title              text not null check (char_length(btrim(title)) between 1 and 120),
  category_id        uuid not null references public.expense_categories(id),
  subcategory_id     uuid references public.expense_categories(id),
  amount_paisa       bigint not null check (amount_paisa > 0 and amount_paisa <= 100000000),
  spent_at           timestamptz not null default now(),
  payment_source     public.payment_source not null,
  paid_by_member_id  uuid references public.tour_members(id),
  split_method       public.split_method not null,
  vendor             text check (char_length(vendor) <= 120),
  description        text check (char_length(description) <= 1000),
  location           text check (char_length(location) <= 160),
  transaction_ref    text check (char_length(transaction_ref) <= 80),
  receipt_path       text,
  booking_id         uuid references public.bookings(id) on delete set null,
  is_advance         boolean not null default false,
  is_committed       boolean not null default false, -- planned + reserved/unpaid commitment
  status             public.expense_status not null,
  split_spec         jsonb not null default '{}'::jsonb,
  recorded_by        uuid,
  approved_by        uuid,
  approved_at        timestamptz,
  rejection_reason   text,
  reversed_by        uuid,
  reversed_at        timestamptz,
  reversal_reason    text,
  supersedes_id      uuid references public.expenses(id),
  idempotency_key    uuid not null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tour_id, idempotency_key),
  check ((payment_source = 'member') = (paid_by_member_id is not null))
);
create index on public.expenses (tour_id, status, spent_at desc);
create index on public.expenses (category_id);

create table public.expense_allocations (
  expense_id    uuid not null references public.expenses(id) on delete cascade,
  member_id     uuid not null references public.tour_members(id),
  share_paisa   bigint not null check (share_paisa >= 0),
  basis_points  int check (basis_points between 0 and 10000),
  primary key (expense_id, member_id)
);
create index on public.expense_allocations (member_id);

-- Money paid OUT of the group fund to a member.
create table public.disbursements (
  id                 uuid primary key default gen_random_uuid(),
  tour_id            uuid not null references public.tours(id) on delete cascade,
  member_id          uuid not null references public.tour_members(id),
  kind               public.disbursement_kind not null,
  amount_paisa       bigint not null check (amount_paisa > 0),
  method             public.payment_method not null,
  reference          text check (char_length(reference) <= 80),
  related_expense_id uuid references public.expenses(id),
  notes              text check (char_length(notes) <= 500),
  status             public.record_status not null default 'completed',
  paid_at            timestamptz not null default now(),
  recorded_by        uuid,
  reversed_by        uuid,
  reversed_at        timestamptz,
  reversal_reason    text,
  idempotency_key    uuid not null,
  created_at         timestamptz not null default now(),
  unique (tour_id, idempotency_key)
);
create index on public.disbursements (tour_id, member_id);

-- Settlement transfers. NULL member = the group fund.
create table public.settlements (
  id                uuid primary key default gen_random_uuid(),
  tour_id           uuid not null references public.tours(id) on delete cascade,
  from_member_id    uuid references public.tour_members(id),
  to_member_id      uuid references public.tour_members(id),
  amount_paisa      bigint not null check (amount_paisa > 0),
  method            public.payment_method not null,
  reference         text check (char_length(reference) <= 80),
  notes             text check (char_length(notes) <= 500),
  status            public.record_status not null default 'completed',
  paid_at           timestamptz not null default now(),
  recorded_by       uuid,
  reversed_by       uuid,
  reversed_at       timestamptz,
  reversal_reason   text,
  idempotency_key   uuid not null,
  created_at        timestamptz not null default now(),
  unique (tour_id, idempotency_key),
  check (from_member_id is not null or to_member_id is not null),
  check (from_member_id is distinct from to_member_id)
);
create index on public.settlements (tour_id);

-- ---------------------------------------------------------------------------
-- Ledger: the financial source of truth (append-only, balanced per group)
--   fund account   : cash held by the group (treasurer)
--   member account : each member's net claim on the group
-- Invariant per entry_group: sum(fund) = sum(member)  =>  fund cash = Σ member balances
-- ---------------------------------------------------------------------------
create table public.financial_ledger (
  id              bigint generated always as identity primary key,
  tour_id         uuid not null references public.tours(id) on delete cascade,
  entry_group     uuid not null,
  entry_type      public.ledger_entry_type not null,
  account         public.ledger_account not null,
  member_id       uuid references public.tour_members(id),
  amount_paisa    bigint not null check (amount_paisa <> 0),
  is_reversal     boolean not null default false,
  reverses_group  uuid,
  source_table    text not null,
  source_id       uuid not null,
  memo            text,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  check ((account = 'member') = (member_id is not null))
);
create index on public.financial_ledger (tour_id, account, member_id);
create index on public.financial_ledger (entry_group);
create index on public.financial_ledger (source_table, source_id);

-- ---------------------------------------------------------------------------
-- Files
-- ---------------------------------------------------------------------------
create table public.receipts (
  id               uuid primary key default gen_random_uuid(),
  tour_id          uuid not null references public.tours(id) on delete cascade,
  kind             public.receipt_kind not null,
  bucket           text not null check (bucket in ('payment-proofs', 'receipts', 'documents')),
  storage_path     text not null,
  file_name        text not null check (char_length(file_name) <= 200),
  mime_type        text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes       int not null check (size_bytes > 0 and size_bytes <= 10485760),
  title            text check (char_length(title) <= 120),
  member_id        uuid references public.tour_members(id),
  payment_id       uuid references public.payments(id) on delete set null,
  expense_id       uuid references public.expenses(id) on delete set null,
  booking_id       uuid references public.bookings(id) on delete set null,
  amount_paisa     bigint check (amount_paisa >= 0),
  transaction_ref  text,
  uploaded_by      uuid,
  created_at       timestamptz not null default now(),
  unique (bucket, storage_path)
);
create index on public.receipts (tour_id, kind, created_at desc);

-- ---------------------------------------------------------------------------
-- Planning & community
-- ---------------------------------------------------------------------------
create table public.itinerary_items (
  id             uuid primary key default gen_random_uuid(),
  tour_id        uuid not null references public.tours(id) on delete cascade,
  kind           public.itinerary_kind not null default 'other',
  title          text not null check (char_length(btrim(title)) between 1 and 120),
  starts_at      timestamptz not null,
  ends_at        timestamptz,
  location_name  text check (char_length(location_name) <= 160),
  maps_url       text check (maps_url is null or maps_url ~* '^https://'),
  notes          text check (char_length(notes) <= 1000),
  is_important   boolean not null default false,
  is_cancelled   boolean not null default false,
  updated_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create index on public.itinerary_items (tour_id, starts_at);

create table public.checklist_items (
  id                  uuid primary key default gen_random_uuid(),
  tour_id             uuid not null references public.tours(id) on delete cascade,
  title               text not null check (char_length(btrim(title)) between 1 and 80),
  is_shared           boolean not null default false,
  owner_member_id     uuid references public.tour_members(id) on delete cascade, -- personal custom item
  assigned_member_id  uuid references public.tour_members(id) on delete set null, -- shared item owner
  sort_order          int not null default 0,
  created_by          uuid,
  created_at          timestamptz not null default now()
);
create index on public.checklist_items (tour_id);

create table public.checklist_progress (
  item_id     uuid not null references public.checklist_items(id) on delete cascade,
  member_id   uuid not null references public.tour_members(id) on delete cascade,
  checked_at  timestamptz not null default now(),
  primary key (item_id, member_id)
);

create table public.polls (
  id                  uuid primary key default gen_random_uuid(),
  tour_id             uuid not null references public.tours(id) on delete cascade,
  question            text not null check (char_length(btrim(question)) between 3 and 200),
  description         text check (char_length(description) <= 500),
  multiple_choice     boolean not null default false,
  is_anonymous        boolean not null default false,
  allow_vote_change   boolean not null default true,
  closes_at           timestamptz,
  closed_at           timestamptz,
  created_by_member   uuid references public.tour_members(id),
  created_at          timestamptz not null default now()
);

create table public.poll_options (
  id          uuid primary key default gen_random_uuid(),
  poll_id     uuid not null references public.polls(id) on delete cascade,
  label       text not null check (char_length(btrim(label)) between 1 and 100),
  sort_order  int not null default 0
);

create table public.poll_votes (
  poll_id     uuid not null references public.polls(id) on delete cascade,
  option_id   uuid not null references public.poll_options(id) on delete cascade,
  member_id   uuid not null references public.tour_members(id) on delete cascade,
  voted_at    timestamptz not null default now(),
  primary key (poll_id, option_id, member_id)
);

create table public.announcements (
  id                uuid primary key default gen_random_uuid(),
  tour_id           uuid not null references public.tours(id) on delete cascade,
  title             text not null check (char_length(btrim(title)) between 1 and 120),
  body              text not null check (char_length(body) between 1 and 4000),
  priority          public.announcement_priority not null default 'normal',
  is_pinned         boolean not null default false,
  notify            boolean not null default true,
  author_member_id  uuid references public.tour_members(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index on public.announcements (tour_id, created_at desc);

create table public.announcement_reads (
  announcement_id  uuid not null references public.announcements(id) on delete cascade,
  member_id        uuid not null references public.tour_members(id) on delete cascade,
  read_at          timestamptz not null default now(),
  primary key (announcement_id, member_id)
);

create table public.memory_posts (
  id          uuid primary key default gen_random_uuid(),
  tour_id     uuid not null references public.tours(id) on delete cascade,
  member_id   uuid not null references public.tour_members(id) on delete cascade,
  image_path  text not null,
  width       int,
  height      int,
  caption     text check (char_length(caption) <= 500),
  taken_at    timestamptz,
  created_at  timestamptz not null default now()
);
create index on public.memory_posts (tour_id, created_at desc);

create table public.memory_reactions (
  post_id     uuid not null references public.memory_posts(id) on delete cascade,
  member_id   uuid not null references public.tour_members(id) on delete cascade,
  emoji       text not null check (emoji in ('❤️', '😂', '😍', '🔥', '🌊', '👏')),
  created_at  timestamptz not null default now(),
  primary key (post_id, member_id, emoji)
);

-- ---------------------------------------------------------------------------
-- Notifications (transactional outbox)
-- ---------------------------------------------------------------------------
create table public.notification_events (
  id               uuid primary key default gen_random_uuid(),
  tour_id          uuid not null references public.tours(id) on delete cascade,
  event_key        text not null unique,
  kind             text not null check (kind in ('payment_confirmed', 'expense_approved', 'expense_corrected', 'refund_processed',
                                                 'payment_reversed', 'budget_threshold', 'payment_reminder', 'announcement',
                                                 'schedule_change', 'settlement', 'test')),
  payload          jsonb not null,
  status           public.notification_status not null default 'pending',
  attempts         int not null default 0,
  next_attempt_at  timestamptz not null default now(),
  locked_until     timestamptz,
  last_error       text,
  created_at       timestamptz not null default now(),
  processed_at     timestamptz
);
create index on public.notification_events (status, next_attempt_at);

create table public.notification_deliveries (
  id          bigint generated always as identity primary key,
  event_id    uuid not null references public.notification_events(id) on delete cascade,
  channel     public.delivery_channel not null,
  target      text not null,
  status      public.delivery_status not null default 'pending',
  attempts    int not null default 0,
  response    text,
  sent_at     timestamptz,
  updated_at  timestamptz not null default now(),
  unique (event_id, channel, target)
);

create table public.push_subscriptions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  tour_id          uuid not null references public.tours(id) on delete cascade,
  member_id        uuid not null references public.tour_members(id) on delete cascade,
  endpoint         text not null unique check (endpoint ~* '^https://'),
  p256dh           text not null,
  auth             text not null,
  user_agent       text,
  created_at       timestamptz not null default now(),
  last_success_at  timestamptz,
  failure_count    int not null default 0,
  disabled_at      timestamptz
);
create index on public.push_subscriptions (tour_id) where disabled_at is null;

-- ---------------------------------------------------------------------------
-- Audit
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id            bigint generated always as identity primary key,
  tour_id       uuid,
  actor_user    uuid,
  action        text not null,
  table_name    text not null,
  record_id     text,
  old_value     jsonb,
  new_value     jsonb,
  reason        text,
  entry_group   uuid,
  created_at    timestamptz not null default now()
);
create index on public.audit_logs (tour_id, created_at desc);
create index on public.audit_logs (table_name, record_id);

-- ---------------------------------------------------------------------------
-- Rate limiting buckets (per user, per action)
-- ---------------------------------------------------------------------------
create table app.rate_limits (
  user_id      uuid not null,
  action       text not null,
  window_start timestamptz not null,
  hits         int not null default 0,
  primary key (user_id, action, window_start)
);
