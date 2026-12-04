# Setup guide

This takes about 30–45 minutes. Everything runs on free plans.

**You need:** a GitHub account, a Supabase account (free), Node.js 20+ (`node -v`), Git, and Telegram on your phone.

---

## 1. Get the code

```bash
git clone https://github.com/USERNAME/st-martin-2k26.git   # or unzip the delivered folder
cd st-martin-2k26
npm ci
```

## 2. Create the Supabase project

1. Go to <https://supabase.com/dashboard> → **New project**.
2. Name it `st-martin-2k26`. Choose a strong database password and save it in a password manager. For region, pick **Southeast Asia (Singapore)**, the closest to Bangladesh.
3. Wait for the project to finish provisioning.
4. Open **Project Settings → API** and copy:
   - **Project URL** → `VITE_SUPABASE_URL`
   - **anon / public key** → `VITE_SUPABASE_ANON_KEY` (this key is meant to be public; RLS protects the data)
   - Note the **project ref**, the `xxxx` in `https://xxxx.supabase.co`.
   - **Never** copy the `service_role` key into the app or the repository.

## 3. Apply the database (schema, security, 8 members)

```bash
npx supabase login                       # opens the browser once
npx supabase link --project-ref YOUR_REF # asks for the database password
npx supabase db push                     # applies supabase/migrations/* in order
```

This creates the tables, ledger, functions, Row-Level Security, five **private** storage buckets, Realtime publication and the tour **ST. MARTIN '26** with the eight members (display names only). It adds no money, emails or phone numbers.

Check it: **Table Editor → tour_members** shows Al, Nusrat, Dhrubo, Pushpita, Joy, Samiha, Sumaiya and Dia.

> If `db push` reports a permission error on `storage.objects` policies (older projects), open **SQL Editor** and run the contents of `supabase/migrations/20261204000600_storage_realtime.sql` there.

## 4. Configure sign-in (email code)

**Authentication → Providers → Email**
- Enable **Email**. **Confirm email** can stay on.
- Set **Email OTP length** to `6`.

**Authentication → Email Templates → Magic Link** — make sure the template contains the code, for example:

```html
<h2>Your ST. MARTIN '26 sign-in code</h2>
<p>Enter this code in the app: <strong>{{ .Token }}</strong></p>
<p>Or tap: <a href="{{ .ConfirmationURL }}">Sign in</a></p>
```

The 6-digit code matters on iPhone: a link opens Safari, not the installed app, but a typed code works inside the app.

**Authentication → URL Configuration**
- **Site URL**: `https://USERNAME.github.io/st-martin-2k26/`
- **Redirect URLs**: add `https://USERNAME.github.io/st-martin-2k26/` and `http://localhost:5173/st-martin-2k26/`

The free plan's built-in email sender allows only a few emails per hour. For eight people that's usually enough. If codes stop arriving, set up free custom SMTP (for example Brevo or Resend) under **Project Settings → Authentication → SMTP**.

## 5. Web Push keys

```bash
npm run vapid
```

This prints a **Public Key** and a **Private Key**. The public key goes in the app (`VITE_VAPID_PUBLIC_KEY`). The private key is a server secret only.

## 6. Server secrets and the notification function

First do the Telegram steps in [TELEGRAM_SETUP.md](TELEGRAM_SETUP.md) to get the bot token and group chat ID. Then:

```bash
CRON_SECRET=$(openssl rand -hex 32); echo "$CRON_SECRET"   # keep this value for step 7

npx supabase secrets set \
  TELEGRAM_BOT_TOKEN='123456:ABC…' \
  TELEGRAM_CHAT_ID='-100…' \
  VAPID_PUBLIC_KEY='B…' \
  VAPID_PRIVATE_KEY='…' \
  VAPID_SUBJECT='mailto:you@example.com' \
  CRON_SECRET="$CRON_SECRET"

npx supabase functions deploy dispatch-notifications --no-verify-jwt
```

`--no-verify-jwt` is intentional: the function checks the caller itself. It accepts either a signed-in tour member or the scheduler's secret.

## 7. Schedule retries and reminders

Open **SQL Editor**, paste `supabase/cron.sql`, replace `YOUR-PROJECT-REF` and the `CRON_SECRET` placeholder, then **Run**. This retries failed deliveries every minute, sends payment-deadline reminders and cleans up expired push subscriptions.

## 8. Run the app locally

```bash
cp .env.example .env.local
# edit .env.local: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_VAPID_PUBLIC_KEY
npm run dev
```

Open <http://localhost:5173/st-martin-2k26/>.

## 9. Bootstrap the first super admin (once)

No member is made an admin automatically. Decide who manages the tour, then:

1. That person opens the app and signs in with their email (enter the 6-digit code). They will see "Join your tour". Leave it there.
2. In **SQL Editor**, run (with their real email and member name):

```sql
select app.bootstrap_super_admin('st-martin-26', 'their-email@example.com', 'Al');
```

This function can only be run from the SQL editor (it is revoked from app users). Reload the app; they now see the dashboard and the **Admin** section.

## 10. Invite everyone else

**Admin → Members & roles → Invite code** next to each member. Send each person their own code privately (for example, by Telegram DM). Each code works once and expires in 14 days; only a hash is stored. They sign in with their email, enter the code, and the account is linked to their profile. Then make someone **Treasurer** if that isn't the super admin (Admin → Make treasurer).

## 11. Configure the tour

In **Admin → Tour**, set the departure and return dates (these drive the countdown), the contribution deadline and emergency information. In **Budget planner**, enter estimates per scenario, set the active scenario and press **Use suggested** or type the contribution per person. Details are in [ADMIN_GUIDE.md](ADMIN_GUIDE.md).

## 12. Deploy

Follow [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) to publish to `https://USERNAME.github.io/st-martin-2k26/`.

## Optional: demo data for testing

Never on the live project. Use a second Supabase project or `npx supabase start` locally:

```bash
psql "$DATABASE_URL" -v email="'you@example.com'" -f supabase/seed/demo_seed.sql
```

This creates a separate tour flagged `is_demo`, which never sends notifications.

## Free-tier notes

- Supabase pauses free projects after about a week with no activity. If that happens, open the dashboard and click **Restore**; no data is lost.
- Storage: 1 GB. Photos are compressed in the browser (memory photos to about 600 KB, receipts to about 900 KB), which leaves room for well over a thousand images.
- Edge Function: the once-a-minute schedule uses about 45,000 of the 500,000 monthly invocations.
