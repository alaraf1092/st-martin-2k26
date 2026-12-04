# Deployment guide — GitHub Pages

Target: `https://USERNAME.github.io/st-martin-2k26/`

The site is static (HTML/JS/CSS). All data lives in Supabase behind authentication and RLS, so a public site exposes no tour information.

## 1. Create the repository

On GitHub: **New repository** → name **`st-martin-2k26`** → **Public** (GitHub Pages on a free account needs a public repo) → create.

```bash
git init -b main          # skip if already a git repo
git add .
git commit -m "ST. MARTIN '26"
git remote add origin https://github.com/USERNAME/st-martin-2k26.git
git push -u origin main
```

**Check before pushing:** `.env`, `.env.local` and `*backup*.json` are git-ignored. The repo contains no secrets and no financial data. The only personal data is the eight first names in `supabase/migrations/20261204000700_seed_st_martin.sql`. If you'd rather keep even those out of a public repo, delete that file before pushing and run its SQL once in the Supabase SQL editor instead.

## 2. Turn on Pages with GitHub Actions

**Settings → Pages → Build and deployment → Source: GitHub Actions.**

## 3. Add the public build variables

**Settings → Secrets and variables → Actions → Variables tab → New repository variable:**

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://YOUR_REF.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | anon public key |
| `VITE_VAPID_PUBLIC_KEY` | VAPID public key |
| `VITE_BASE_PATH` | *(optional)* defaults to `/st-martin-2k26/`; set `/` for a custom domain |

These are *variables*, not secrets, because they end up in the public JavaScript anyway. Never add the service-role key, Telegram token or VAPID private key here.

## 4. Deploy

Push to `main`, or go to **Actions → Deploy to GitHub Pages → Run workflow**. The workflow:

1. type-checks; runs unit tests, the PostgreSQL integration tests (real migrations), the Edge Function tests and the Playwright tests;
2. builds with the correct base path; writes `404.html` (SPA deep-link fallback) and `.nojekyll`;
3. publishes `dist/` to Pages.

It takes about 4–6 minutes. The URL appears in the **deploy** job.

## 5. After the first deploy

- Supabase **Authentication → URL Configuration**: Site URL and Redirect URL must be exactly `https://USERNAME.github.io/st-martin-2k26/`.
- Open the site on your phone, sign in, then install it:
  - **Android / Chrome:** menu ⋮ → **Install app**.
  - **iPhone / Safari (iOS 16.4+):** Share → **Add to Home Screen**. Open it from the Home Screen, then turn on notifications in Settings.
  - **Desktop Chrome / Edge:** the install icon in the address bar.

## Backend changes later

New migrations: `npx supabase db push`. Function changes: `npx supabase functions deploy dispatch-notifications --no-verify-jwt`.
Or use **Actions → Deploy Supabase backend** after adding the secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_REF`.

## How routing and PWA work on a project subpath

- `vite.config.ts` sets `base` to `/st-martin-2k26/`. The router uses the same `basename`, and the manifest's `start_url`, `scope` and `id` all use it.
- GitHub Pages has no server rewrites, so `index.html` is copied to `404.html`. A direct visit to `/st-martin-2k26/reports` still loads the app.
- The service worker (`sw.js`) is served from the subpath, so its scope is exactly `/st-martin-2k26/`. It precaches public assets only and never caches Supabase API, Realtime or Storage responses.
- When a new version is deployed, open apps show **"A new version is ready → Update"**.

## Custom domain (optional)

Add the domain in **Settings → Pages**, set the variable `VITE_BASE_PATH=/`, redeploy, and update the Supabase Site and Redirect URLs.
