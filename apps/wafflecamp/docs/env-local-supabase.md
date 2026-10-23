# .env.local for Supabase local

Use Supabase local (Studio, API, Inbucket) with the Next.js app.

## One-time setup

1. Start Supabase locally:
   ```bash
   supabase start
   ```

2. Write Supabase local vars into `.env.local`:
   ```bash
   pnpm run setup:env:supabase
   ```

   This sets (or overwrites) in `.env.local`:

   - `SUPABASE_URL` → `http://127.0.0.1:54321`
   - `NEXT_PUBLIC_SUPABASE_URL` → `http://127.0.0.1:54321`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` → local anon/publishable key
   - `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` → local service role key
   - `SUPABASE_JWT_SECRET` → local JWT secret
   - `NEXT_PUBLIC_APP_URL` → `http://localhost:3000`

   Any other entries in `.env.local` (e.g. Sanity, Resend) are left unchanged.

3. Add any other secrets you need (e.g. `SANITY_API_READ_TOKEN` for Sanity draft/presentation mode).

## After `supabase stop` / `supabase start`

If you run `supabase start` again later, keys stay the same for the same project. If you reset the project or keys change, run:

```bash
pnpm run setup:env:supabase
```

again to refresh the Supabase vars in `.env.local`.

## Local URLs (from CLAUDE.md)

- **API:** http://127.0.0.1:54321  
- **Studio:** http://127.0.0.1:54323  
- **Inbucket (mail):** http://127.0.0.1:54324  

Then run the app with `pnpm dev` (http://localhost:3000).

## Postgres `app.settings.*` (pg_cron / BM sync)

Migration `supabase/migrations/00235_bm_sync_cron.sql` schedules `sync-burn-data-daily` via **pg_cron** + **pg_net**. The job body reads:

- `app.settings.supabase_url` — project API URL (same value as `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL`, e.g. `http://127.0.0.1:54321` locally or `https://<ref>.supabase.co` in production)
- `app.settings.service_role_key` — service role JWT (same value as `SUPABASE_SERVICE_ROLE_KEY`)

These GUCs are **not** set by any migration (they are secrets / environment-specific). If either is missing, the job logs a **WARNING** and **skips** the HTTP call; the rest of the app still works.

**Operators** should provision both on the database instance used by pg_cron (hosted Supabase SQL Editor, Terraform, or your runbook), using whatever mechanism your org uses for DB-level secrets. Local developers can ignore the warning unless they need the cron job to fire against local Edge Functions.

See also: Edge Function `supabase/functions/sync-burn-data` (validates service role for cron-triggered requests).
