# Security report

## Threat model

Eight trusted friends, but money is involved, so the app assumes **mistakes, double taps, flaky networks, a lost phone, and one curious member** trying to see or change what they shouldn't. The site is public on GitHub Pages, so anything in the browser bundle is public.

## Controls

| Area | Control | Where |
|---|---|---|
| Authentication | Supabase Auth with email OTP/magic link (PKCE). No passwords stored by the app. | `src/pages/Login.tsx`, `src/lib/supabase.ts` |
| Onboarding | No automatic admins. The first super admin is bootstrapped only from the SQL editor (function revoked from API roles). Others join with one-time, 14-day invite codes; only SHA-256 hashes are stored; redemption is rate-limited (10/hour). | `…0400…sql` |
| Authorisation | RLS on **every** public table. Financial tables have no `INSERT/UPDATE/DELETE` grant for app users; changes go through `SECURITY DEFINER` functions with `search_path` pinned, which check membership and role on every call. Anonymous role: no table access and no function execute. | `…0500_rls.sql`, `…0300_finance.sql` |
| Privacy between members | Members read their own payment rows (transaction IDs, notes, proofs). Others get a sanitised `payment_feed` (amount, method, status only). Payment-proof files are readable only by the payer and admins. | RLS + storage policies |
| Private files | All five buckets are private, with MIME and size limits. Access is by short-lived signed URLs; uploads go only into the uploader's own folder. Payment proofs and receipts can't be deleted through the API (audit trail). | `…0600…sql`, `src/lib/storage.ts` |
| Financial integrity | Integer paisa; balanced double-entry ledger (deferred trigger); append-only ledger; allocation sums enforced; immutable confirmed records; reversals and corrections instead of edits; finalisation lock. | `…0200…sql`, `…0300…sql` |
| Concurrency | Per-tour advisory locks, row locks with state checks, idempotency keys, unique live transaction references. Tested with parallel requests. | `tests/db/finance.test.ts` |
| Audit | A trigger records actor, time, old/new JSON, reason and transaction ID for payments, expenses, allocations, disbursements, settlements, budgets, targets, members, roles, tours and settings. | `app.audit_row` |
| Secrets | Only the Supabase URL, anon key and VAPID *public* key are in the frontend. The Telegram token, VAPID private key, cron secret and service role exist only as Supabase function secrets or in Vault. `.env*` and backups are git-ignored. | `.env.example`, `.gitignore` |
| Edge Function | Accepts only a signed-in tour member (JWT verified against Auth) or a constant-time-compared cron secret. Uses the service role internally; never returns tour data. | `supabase/functions/dispatch-notifications` |
| Notifications | Outbox rows are written inside the business transaction, so a rolled-back transaction can't notify. Unique event keys and unique deliveries prevent duplicates; leases stop two workers processing the same event. User text is HTML-escaped for Telegram. Demo tours never notify. | |
| Input validation | Lengths, formats and ranges are checked in the database (CHECK constraints plus function validation); the client validates too, for usability only. Money input is parsed by string arithmetic. CSV export neutralises formula injection. React escapes all rendered text; there is no `dangerouslySetInnerHTML`. | |
| Rate limiting | Per user: payment submissions (30 per 10 min), expenses (60 per 10 min), polls (10/h), invite redemption (10/h), test notifications (5 per 10 min). | `app.rate_limit` |
| Offline safety | The service worker caches only public build assets; Supabase responses are never cached. Mutations fail fast offline (no hidden queue) and the UI disables recording while offline. The query cache is cleared on sign-out. | `src/sw.ts`, `src/main.tsx` |
| Sessions | Supabase session in localStorage (standard for SPAs), auto-refresh. Signing out also removes the device's push subscription. | |
| Backups | Export is admin-only. Restore creates a separate locked tour and refuses any backup whose balances don't match its checksum. | `import_tour_backup` |

## Residual risks and recommendations

1. **Mobile-banking payments are verified by people.** No bKash/Nagad API is integrated, so the treasurer must check every transaction ID in their own app before confirming.
2. **localStorage session.** A compromised browser (malicious extension, XSS in a dependency) could read the session. Mitigations: no third-party scripts or analytics, React escaping, minimal dependencies. Keep devices locked.
3. **Treasurer power.** A treasurer can record and reverse money. Every action is audited and visible in the ledger; review the audit log and run *Check ledger* regularly.
4. **Public repository.** The eight first names are in a migration. Remove that file before pushing if you prefer (see DEPLOYMENT_GUIDE).
5. **Telegram retries.** If Telegram accepts a message but the function crashes before recording it, a retry could post it twice. The window is milliseconds; Telegram has no idempotency API.
6. **Free-tier email limits.** Supabase's default SMTP is rate-limited. Use custom SMTP for reliability.
7. **Supabase platform specifics not exercised here:** storage policies and pg_cron were tested against a PostgreSQL stand-in, not a live Supabase project. See TEST_REPORT.md.

## Dependency hygiene

There are no paid APIs. Runtime dependencies: React, React Router, TanStack Query, Supabase JS, Radix Dialog, Framer Motion, Lucide, Recharts, jsPDF + autotable, write-excel-file, sonner, and self-hosted fonts. Run `npm audit` before each release.
