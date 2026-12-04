# Database schema

PostgreSQL (Supabase). Migrations live in `supabase/migrations/` and are applied in filename order:

| File | Contents |
|---|---|
| `…0100_core_schema.sql` | enums and all tables |
| `…0200_helpers_and_triggers.sql` | identity helpers, ledger integrity, immutability guards, audit trigger, outbox |
| `…0300_finance.sql` | split engine, payments, expenses, disbursements, settlements, summaries, plan, finalisation |
| `…0400_admin_and_community.sql` | categories seed, tour creation, bootstrap, invites, roles, polls, triggers, reminders, dispatcher helpers, backup/restore |
| `…0500_rls.sql` | grants and Row-Level Security policies |
| `…0600_storage_realtime.sql` | private buckets, storage policies, Realtime publication |
| `…0700_seed_st_martin.sql` | the ST. MARTIN '26 tour with 8 member names |

## Money

All amounts are `bigint` **paisa** (৳1 = 100 paisa). No `float`/`numeric` money columns. Aggregates are cast back to `bigint`, and percentages use integer basis points (100 % = 10 000) with floor division.

## Accounting model

`financial_ledger` is the source of truth. It has two account kinds:

- `fund`: cash held by the group (one per tour)
- `member`: each member's net claim (one per member). **> 0** means the group owes them; **< 0** means they owe the group.

| Event | Fund | Member accounts |
|---|---|---|
| Contribution confirmed (payer p, X) | +X | p: +X |
| Expense from fund (E, shares sᵢ) | −E | i: −sᵢ |
| Expense paid by member p | — | p: +E, i: −sᵢ |
| Reimbursement / refund to m | −X | m: −X |
| Settlement a → b | — | a: +X, b: −X |
| Settlement a → fund / fund → b | +X / −X | a: +X / b: −X |

**Invariant:** in every `entry_group`, Σ fund = Σ member. This is checked by a *deferred constraint trigger* at commit, so **fund cash = Σ member balances** always holds. Further guarantees:

- `financial_ledger` rejects `UPDATE` and `DELETE` for every role. Corrections are new rows with `is_reversal = true` and `reverses_group`.
- `expense_allocations` must sum to the expense amount (deferred constraint trigger).
- Inserts are refused while the tour is `finalized`.
- Confirmed or approved rows in `payments`, `expenses`, `disbursements` and `settlements` cannot have their amounts changed or be deleted; only the allowed status transitions are possible.

Derived figures (dashboard, member statements, settlement) are computed from the ledger by `app.member_figures`, `app.summary`, `budget_report` and `app.plan`.

## Concurrency and idempotency

- Every money-moving function takes `pg_advisory_xact_lock(tour)`, so operations within a tour are serialised. Two simultaneous expenses cannot overdraw the fund, and two settlements of the same debt cannot both succeed.
- Rows are locked with `SELECT … FOR UPDATE` and state transitions are checked (`pending → confirmed` once only).
- Each create call carries a client-generated `idempotency_key` (unique per tour). A retry or double tap returns the original row.
- `payments_live_ref_uniq`: a transaction reference may be *pending or confirmed* only once per method (case-insensitive).

## Tables

| Table | Purpose |
|---|---|
| `tours` | a tour: dates, default contribution, active scenario, status (`planning/active/completed/finalized`), `is_demo` |
| `tour_settings` | feature switches, alert thresholds, reminder days, hero image, emergency info |
| `profiles` | one per auth user (locale, theme) |
| `tour_members` | the people (display name, initials, avatar, participation, notification prefs, optional `user_id`) |
| `member_roles` | elevated roles: `super_admin`, `treasurer` |
| `tour_invites` | one-time invite codes (SHA-256 hash only) |
| `contribution_targets` | per-member target overrides |
| `expense_categories` | configurable categories and subcategories, each mapped to a budget group |
| `budgets` | estimate per (tour, scenario, budget group) |
| `payments` | contributions, with verification fields, reference, proof path, status |
| `payment_verifications` | history: submitted / confirmed / rejected / reversed |
| `expenses` | expenses (planned / pending / approved / rejected / reversed), source, split spec, `supersedes_id` for corrections |
| `expense_allocations` | per-member shares (sum = amount) |
| `disbursements` | fund → member reimbursements and refunds |
| `settlements` | transfers between members and/or the fund |
| `financial_ledger` | append-only double-entry ledger |
| `bookings` | bus / ship / hotel bookings with booking and payment status |
| `receipts` | metadata for files in private buckets (proofs, receipts, documents) |
| `itinerary_items`, `checklist_items`, `checklist_progress` | planning |
| `polls`, `poll_options`, `poll_votes` | voting (one vote set per member, changeable if allowed) |
| `announcements`, `announcement_reads` | board and read status |
| `memory_posts`, `memory_reactions` | private photo wall |
| `notification_events` | transactional outbox (unique `event_key`, status, attempts, back-off, lease) |
| `notification_deliveries` | one row per (event, channel, target): dedup and delivery log |
| `push_subscriptions` | Web Push endpoints per device (failure count, auto-disable) |
| `audit_logs` | who, when, old, new, reason, transaction id for every financial and admin table |
| `app.rate_limits` | fixed-window limits for submissions, invite redemption, polls |

## Main functions (RPC)

Payments: `submit_payment`, `verify_payment`, `reverse_payment`, `cancel_pending_payment`, `payment_feed`.
Expenses: `create_expense`, `approve_expense`, `reject_expense`, `cancel_expense`, `reverse_expense`, `correct_expense`, `preview_split`.
Payouts and settlement: `record_disbursement`, `reverse_disbursement`, `record_settlement`, `reverse_settlement`, `settlement_plan`, `publish_settlement`, `finalize_tour`, `reopen_tour`.
Reporting: `tour_financial_summary`, `member_financials`, `budget_report`, `ledger_integrity`, `export_tour_backup`, `import_tour_backup`.
Members: `my_tours`, `create_invite`, `redeem_invite`, `set_member_role`, `admin_upsert_member`, `update_my_member`, `unlink_member_account`, `set_contribution_target`, `create_tour`.
Community: `create_poll`, `cast_vote`, `poll_results`, `close_poll`, `mark_announcement_read`, `send_test_notification`.
Service-role only: `claim_notification_events`, `finish_notification_event`, `run_scheduled_jobs`. SQL-editor only: `app.bootstrap_super_admin`.

## Storage buckets (all private)

Path convention: `<tour_id>/<member_id>/<uuid>.<ext>`.

| Bucket | Read | Write |
|---|---|---|
| `payment-proofs` | the payer + treasurer/super admin | own folder |
| `receipts` | tour members | own folder |
| `documents` | tour members | treasurer/super admin |
| `avatars`, `memories` | tour members | own folder |

Files are opened through signed URLs that expire after 5–10 minutes (1 hour for avatars and photos).
