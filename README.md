# ST. MARTIN '26

**8 Friends. One Island. Endless Memories.**

A real-time group tour manager and expense tracker for a trip to Saint Martin's Island, Bangladesh. It is an installable PWA (Android, iPhone, desktop) on GitHub Pages, with a Supabase backend on the free tier.

| | |
|---|---|
| Currency | Bangladeshi Taka (৳), stored as integer **paisa** — never floating point |
| Timezone | Asia/Dhaka |
| Languages | English (default), Bangla (UI labels) |
| Members seeded | Al, Nusrat, Dhrubo, Pushpita, Joy, Samiha, Sumaiya, Dia (names only, no contact or financial data) |

## What it does

- **Live financial dashboard**: budget, collection (expected / confirmed / pending), expenses, available fund, outstanding dues, upcoming and committed costs, average per person, emergency reserve and budget utilisation. It updates in every open browser without refreshing (Supabase Realtime).
- **Payments**: full or partial instalments by bKash, Nagad, Rocket, cash, bank transfer or other, each with a transaction ID and an optional private proof. Members submit and the treasurer verifies. Duplicate transaction IDs are rejected. Overpayments, refunds and reversals are supported. *Mobile-banking transfers are **not** detected automatically; the treasurer confirms them by hand.*
- **Expenses and splitting**: everyone equally, selected members, custom amounts, percentages, or personal. An expense can be paid from the group fund or personally by a member. There are also planned and committed (unpaid) costs, member claims with approval, and corrections. Shares always add up to the exact paisa.
- **Settlement**: per-member final cost, payable or receivable, and a suggested minimum-transfer plan. Settlements are recorded once, then the books are finalised and locked; reopening is audited.
- **Budget planner**: Budget-friendly, Standard and Premium scenarios, 80/90/100 % alerts, a suggested contribution, and per-member targets.
- **Trip tools**: itinerary timeline with Maps links, collaborative packing checklist, bookings and private documents, real-time polls, an announcement board with read status, a private memory wall, and a receipt vault with signed-URL previews.
- **Notifications**: Telegram group messages and true Web Push (works with the app closed). Both are sent from an outbox only **after** a transaction commits, with dedup, retries and delivery logs.
- **Reports and exports**: PDF (full report, member statements, settlement), Excel (expenses, payments), CSV ledger, JSON backup and a verified restore.
- **Roles**: Super Admin, Treasurer and Member, enforced by PostgreSQL Row-Level Security and server functions, not only by hidden buttons.

## Architecture

```
GitHub Pages (static PWA)  ──HTTPS──>  Supabase
  React + TS + Vite                      ├─ Auth (email OTP / magic link)
  Tailwind, Radix, Framer Motion         ├─ Postgres: ledger, RLS, SECURITY DEFINER RPCs, audit triggers
  Recharts, jsPDF, write-excel-file      ├─ Realtime (postgres_changes, RLS-filtered)
  Service worker (Workbox, Web Push)     ├─ Storage (5 private buckets, signed URLs)
                                         └─ Edge Function dispatch-notifications ──> Telegram Bot API
                                              ▲ pg_cron every minute                 └─> Web Push services
```

**Financial model.** A double-entry ledger (`financial_ledger`) has two account kinds: the *group fund* (cash held by the treasurer) and one *member* account per person. Every transaction group must balance (Σ fund = Σ member, enforced by a deferred constraint trigger), so **fund cash always equals the sum of member balances**. Ledger rows are append-only; mistakes are fixed with reversal entries. All money-moving RPCs take a per-tour advisory lock, are idempotent (client-generated keys), and write an audit row with the actor, old and new values, the reason and the transaction ID. See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

## Quick start

```bash
npm ci
cp .env.example .env.local   # fill in your Supabase URL + anon key
npm run dev                  # http://localhost:5173/st-martin-2k26/
```

Full instructions: **[SETUP_GUIDE.md](SETUP_GUIDE.md)**, then [TELEGRAM_SETUP.md](TELEGRAM_SETUP.md), [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) and [ADMIN_GUIDE.md](ADMIN_GUIDE.md).

## Tests

```bash
npm test            # unit (money, split engine, settlement, dates)
npm run test:db     # real PostgreSQL 16 + every migration: payments, splits, RLS, concurrency, settlement…
npm run test:e2e    # Playwright: the built PWA in Chrome (mobile + desktop) against a mocked API
deno test -A --config supabase/functions/deno.json --unsafely-ignore-certificate-errors=127.0.0.1 supabase/functions/tests/   # Telegram/Web Push
```

Results, and what could **not** be verified without live credentials, are in [TEST_REPORT.md](TEST_REPORT.md). Security notes are in [SECURITY_REPORT.md](SECURITY_REPORT.md).

## Design

The look is ocean-at-dusk: deep navy (`#0A1F33`, `#06141F`), lagoon turquoise (`#2BC4B4`), sea-grass green (`#2E9E6E`), sun (`#F5B83D`) and coral for amounts owed. Light mode is sand (`#F2E8D5`). Type is **Bricolage Grotesque** for display, **Manrope** (tabular figures) for text and money, and **Hind Siliguri** for Bangla, all self-hosted. The one bold element is the **ferry-ticket hero**: the countdown sits above a perforated tear line and the group fund sits on the stub. The default hero art is an original illustration. Set a licensed photo of your own in Admin → Tour → Hero photo URL.

## Project layout

```
src/                    React app (pages/, components/, hooks/, lib/, sw.ts)
supabase/migrations/    schema, ledger, RPCs, RLS, storage, realtime, seed (8 members)
supabase/functions/     dispatch-notifications Edge Function + Deno tests
supabase/cron.sql       pg_cron schedule (run once)
supabase/seed/demo_seed.sql   demo data for development ONLY (is_demo, no notifications)
tests/                  unit/, db/ (PostgreSQL integration), e2e/ (Playwright)
.github/workflows/      deploy.yml (test → build → Pages), supabase.yml (manual backend deploy)
```

## Screenshots

Rendered from the production build with demo numbers (not real data):

| Dashboard (desktop) | Dashboard (phone) | Splitting an expense |
|---|---|---|
| ![](docs/screenshots/home-desktop.png) | ![](docs/screenshots/home-mobile.png) | ![](docs/screenshots/expense-mobile.png) |
