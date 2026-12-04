# Test report

Run on 5 Dec 2026 (Asia/Dhaka) in a Linux build sandbox: Node 22, PostgreSQL 16.15, Deno 2.9, Chrome 158 (Playwright 1.50). Every number below comes from an actual run; nothing is estimated.

| Suite | Command | Result |
|---|---|---|
| Type-check (strict TS) | `npx tsc -p tsconfig.json --noEmit` | ✅ no errors |
| Unit | `npm test` | ✅ **23 / 23** |
| Database integration (real PostgreSQL, all migrations) | `npm run test:db` | ✅ **43 / 43** |
| Edge Function (Deno) | `npm run test:functions` | ✅ **7 / 7** |
| End-to-end (Playwright, built PWA, mobile + desktop) | `npm run test:e2e` | ✅ **57 passed**, 5 skipped (see below) |
| Production build | `npm run build` | ✅ builds; `404.html`, `.nojekyll`, `sw.js`, manifest generated |
| Dependency audit (runtime) | `npm audit --omit=dev` | ✅ 0 vulnerabilities (after upgrading jsPDF 4, React Router 7, write-excel-file 4) |

## What each suite proves

### Database integration — `tests/db/finance.test.ts`
This suite runs the **actual migration files** on PostgreSQL 16, with a small stub (`tests/db/supabase_stub.sql`) for Supabase's `auth`, `storage` and roles. Calls run as the `authenticated` role with a JWT `sub`, exactly as PostgREST does.

- **Seed:** exactly the 8 named members in order, unlinked, with **no money** and six top-level categories.
- **Onboarding:** invite codes are stored hashed, are single-use and case-tolerant, and can't claim an already-linked member. The bootstrap function can't be called by app users.
- **Access control:** anonymous users can read nothing. A signed-in outsider sees no tour data and is refused by RPCs. Members can't insert ledger rows, update payments or grant roles directly. Only the treasurer or super admin confirms payments; members only submit their own. Only super admins manage roles, and the last super admin can't be removed. Payment rows (references, proofs) are private, while the sanitised feed is shared. **Storage policies:** a payment proof is readable by the payer and admins and *not* by another member, and nobody can upload into someone else's folder.
- **Partial payments**, pending → confirmed, expected / confirmed / pending / outstanding figures, fund balance.
- **Duplicate rejection** (case-insensitive transaction ID); **idempotent replay** returns the same row; a rejected payment frees its reference. A transaction ID is required for bKash/Nagad/Rocket/bank; rejection requires a reason.
- **Overpayment, reversal with a full audit row** (actor, old/new status, reason, transaction ID); double reversal is refused; ledger rows net to zero.
- **Immutability:** even the database owner can't update or delete ledger rows or confirmed payments.
- **Notifications after commit only:** a rolled-back confirmation leaves no event. Exactly one event per payment, with the correct payload.
- **Equal split** with paisa remainders (100003 → 12501×3 + 12500×5). **Joy pays ৳2,400** for eight: each −৳300, Joy +৳2,100, fund unchanged. **Only Al, Dhrubo, Joy and Dia** pay ৳500 of ৳2,000. Percentage split with largest-remainder rounding is **identical to the client engine**, and 25 random equal/selected splits match between SQL and TypeScript. Custom and percentage totals must match. **Personal** expenses (fund-paid and member-paid). **Insufficient fund** is refused.
- **Member claims:** pending, then approve or reject; rejection never touches the ledger. **Planned/committed** costs don't reduce cash until paid. **Corrections** reverse and supersede, with a notification.
- **Reimbursement** is capped and can't be paid twice. **Refund** is capped at the positive balance.
- **Settlement plan:** the SQL plan equals the TypeScript mirror and has at most n transfers. Recording every line brings **all balances and the fund to exactly zero**. Over-settlement and paying a line twice are refused.
- **Finalisation:** only a super admin can finalise; it locks everything, can't be bypassed by a direct update, and reopening requires a reason and is audited. Forced finalisation requires a reason.
- **Concurrency (parallel connections):** three simultaneous fund expenses → exactly one succeeds and the fund is never overdrawn. Five simultaneous confirmations of one payment → one ledger posting and one notification. Four double-taps with one idempotency key → one payment. Two parallel settlements of one debt → one succeeds.
- **Budgets:** the report, suggested contribution and integer utilisation are correct; the 80 % alert fires once and doesn't repeat.
- **Dispatcher leases:** two concurrent claimers never get the same event, and the function is not callable by app users.
- **Polls:** single choice enforced, vote change allowed, anonymous results hide voters.
- **Backup → restore:** a new locked tour with identical balances; a tampered backup is refused.
- **Payment-deadline reminders:** the 7- and 3-day reminders fire once each and list only members who still owe.
- **Demo tours** never emit notifications.
- The **ledger integrity** report stays balanced (fund = Σ member balances).

### Unit — `tests/unit`
Money parsing uses string arithmetic (`19.99` → 1999, Bangla digits). Formatting covers lakh/k compact forms and Bangla numerals. The split engine is tested on 200 random percentage splits that always sum exactly, plus withdrawn members, duplicates and strangers. The settlement plan is tested on 300 random balance sets that always reach zero in ≤ n transfers. Also covered: countdown phases, Asia/Dhaka date handling, CSV formula-injection escaping, and error messages.

### Edge Function — `supabase/functions/tests`
- Telegram texts for payments and expenses **match the specified format character for character**. User text is HTML-escaped, and every event kind renders.
- The Telegram client against a local mock: success, 429 (retryable) and 403 (not retryable).
- **Web Push against a local HTTPS mock push service:** a real RFC 8291 `aes128gcm` encrypted request with a VAPID `Authorization` header, sent to a subscription generated like a browser's. HTTP 410 marks the subscription as gone.
- `deno check` passes on the dispatcher.

### End-to-end — `tests/e2e/app.spec.ts`
The production build runs in Chrome on a **Pixel 7 profile** and a **1366×900 desktop**, with Supabase's HTTP API mocked:
- the sign-in screen; the dashboard ticket hero with a **live ticking countdown** and fund; all 14 dashboard figures; charts;
- the bottom nav with a centre Add button on mobile, and the sidebar on desktop; the More sheet; the Add sheet;
- all 8 members and a member dashboard;
- the expense split preview (Joy's ৳2,400 → ৳300 × 8 and "group owes ৳2,100"; selected members ৳500 × 4); a custom-split mismatch is blocked before any request is sent;
- a payment that needs a bKash transaction ID, and whose request carries **exact paisa (200050)** and an idempotency key;
- **offline mode:** the banner appears and recording is disabled;
- 15 pages render with **no uncaught errors**; over-budget warning; settlement plan;
- **PWA:** the manifest `start_url`/`scope` equal `/st-martin-2k26/`, icons load, the service worker registers with that scope, and deep links work;
- **exports:** the full-report and settlement PDFs start with `%PDF-`, the Excel files are valid zip (`PK`) containers, the CSV ledger has the right header, and member statements download.

Skipped: the duplicate mobile run of the download test, and `tests/e2e/live.spec.ts` (2 tests × 2 viewports), which needs a live staging project (see below).

**Bugs found and fixed by these tests during the build:**
1. Realtime reconnect handler recursed infinitely (stack overflow) when the connection closed. *Fixed with a channel-identity guard.*
2. Segmented-control buttons inside forms acted as submit buttons, so tapping "A member, personally" submitted the expense. *All non-submit buttons now default to `type="button"`.*
3. Budget utilisation and averages were rounded *up* by numeric casting. *Now integer floor everywhere.*
4. An enum comparison in the delete guard raised an error for payments. *Fixed.*
5. Restoring the same backup twice collided on the tour slug. *A random suffix is now used.*

## Not verified here — requires your live credentials

These parts are implemented and partly tested with stand-ins, but have **not** been run against real services from this sandbox:

| Item | Status | How to verify |
|---|---|---|
| Migrations on a hosted Supabase project (esp. `storage.objects` policies, Realtime publication) | ⚠️ unverified live; passes on PostgreSQL 16 with a stub | `npx supabase db push`, then the checks in SETUP_GUIDE §3 |
| Supabase Auth email OTP / magic link delivery | ⚠️ unverified | Sign in with your email |
| **Real-time sync across two separate browser sessions** | ⚠️ unverified live; reconnect logic E2E-tested with the socket closed | `tests/e2e/live.spec.ts` against a staging project (set the `E2E_*` env vars) |
| Telegram delivery to "St Martin 2k26" | ⚠️ unverified (api.telegram.org not reachable from the sandbox; client tested against a mock) | Admin → Notifications → Send test |
| Actual Web Push delivery through FCM / Apple / Mozilla push services | ⚠️ unverified (encryption and VAPID tested against a mock push service) | Enable push on a phone, then Send test |
| Edge Function running on Supabase (dispatcher end-to-end with PostgREST) | ⚠️ unverified (type-checked and unit-tested; running PostgREST locally was not possible here) | Deploy, then Send test and check the Notifications log |
| pg_cron schedule firing on Supabase | ⚠️ unverified live (the reminder logic itself is tested in the DB suite) | Set a deadline 1 day ahead and watch the log |
| PWA install prompt and iPhone Home Screen behaviour on real devices | ⚠️ unverified (manifest and service worker verified in Chrome) | Install on Android and iPhone |
| GitHub Pages production deployment | ⚠️ unverified (workflow written; build output and 404 fallback verified locally) | Push to `main` |
| Supabase free-tier quotas under real usage | ⚠️ estimated, not measured | Dashboard → Usage |

Commands to re-run everything locally:

```bash
npm ci
npm run test:all            # unit, db, functions, build, e2e (needs PostgreSQL 15/16 binaries + Deno + Chromium)
```
