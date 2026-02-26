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

   Any other entries in `.env.local` (e.g. Storyblok, Resend) are left unchanged.

3. Add any other secrets you need (e.g. `NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN`).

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
