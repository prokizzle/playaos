# Google Sign-In for Local Development

This guide sets up **Sign in with Google** (Supabase Auth) for local development. It follows [Supabase’s Login with Google](https://supabase.com/docs/guides/auth/social-login/auth-google) docs.

## Prerequisites

- A Google Cloud project with the **Google Auth Platform** (OAuth) configured
- Supabase running locally (`supabase start`)

## 1. Google Cloud Console setup

### Create or use an OAuth 2.0 Client ID

1. Open [Google Cloud Console](https://console.cloud.google.com/home/dashboard) and select your project (or create one).
2. Go to [APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials).
3. Under **OAuth 2.0 Client IDs**, create a client or use an existing **Web application** client.
4. Configure:

**Authorized JavaScript origins**

- `http://localhost:3000` (standard local dev)
- `http://127.0.0.1:3000` (optional, if you use 127.0.0.1)
- `https://local.wafflecamp.com` (if you use `pnpm dev:local`)

**Authorized redirect URIs**

- **Supabase Auth callback (required for Sign in with Google):**
  - Standard local: `http://127.0.0.1:54321/auth/v1/callback`
  - SSL local (`pnpm dev:local`): `https://api.local.wafflecamp.com/auth/v1/callback`
- **App callback (for admin Google Calendar/Drive/Contacts):**
  - `http://localhost:3000/api/auth/google/callback` (or your `NEXT_PUBLIC_APP_URL` + `/api/auth/google/callback`)
  - For SSL local: `https://local.wafflecamp.com/api/auth/google/callback`

5. Save and copy the **Client ID** and **Client secret**.

### Scopes (optional for Sign-In)

Supabase Auth only needs basic profile scopes. In [Data Access (Scopes)](https://console.cloud.google.com/auth/scopes) ensure:

- `openid`
- `.../auth/userinfo.email`
- `.../auth/userinfo.profile`

These are usually already available. Extra scopes (e.g. Calendar, Drive) are for admin features, not for the Sign in with Google button.

## 2. Environment variables

Supabase Auth reads from the same `.env` that `supabase start` uses (project root). Add or confirm:

```bash
# Google OAuth — used by both Supabase Auth (Sign in with Google) and admin Google services
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret

# Supabase Auth Google redirect (required for Google Sign-In to work locally)
# Standard local (pnpm dev):
SUPABASE_GOOGLE_REDIRECT_URI=http://127.0.0.1:54321/auth/v1/callback
# SSL local (pnpm dev:local), use instead:
# SUPABASE_GOOGLE_REDIRECT_URI=https://api.local.wafflecamp.com/auth/v1/callback

# Next.js (admin Google Calendar/Drive/Contacts) — client ID must be public for browser OAuth
NEXT_PUBLIC_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
```

Use the **same** Client ID for `GOOGLE_CLIENT_ID` and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` if you use one OAuth client for both Sign-In and admin features.

## 3. Supabase config

The project’s `supabase/config.toml` already configures the Google provider:

- `[auth.external.google]` is enabled.
- `client_id` and `secret` use `env(GOOGLE_CLIENT_ID)` and `env(GOOGLE_CLIENT_SECRET)`.
- `redirect_uri` uses `env(SUPABASE_GOOGLE_REDIRECT_URI)` — set this in `.env` as in step 2.
- `skip_nonce_check = true` so Google Sign-In works in local dev.

No code changes are required if `.env` is set correctly.

## 4. Redirect allow list

Supabase Auth only redirects back to URLs in its allow list. In `supabase/config.toml` you should have:

- `site_url` — e.g. `https://local.wafflecamp.com` or `http://localhost:3000` depending on how you run the app.
- `additional_redirect_urls` — include your app’s auth callback, e.g.:
  - `http://localhost:3000/auth/callback`
  - `https://local.wafflecamp.com/auth/callback`

Our config already includes these. After changing `site_url` or redirect URLs, run `supabase stop` then `supabase start` so Auth picks up the change.

## 5. Run and test

1. Set the env vars in `.env` (and `SUPABASE_GOOGLE_REDIRECT_URI` for your mode: standard or SSL local).
2. Start Supabase: `supabase start`
3. Start the app: `pnpm dev` or `pnpm dev:local`
4. Open the login page and click **Continue with Google**.
5. Sign in with a Google account. You should be redirected back to the app and end up on the member dashboard (or the path for your role).

## Troubleshooting

- **Redirect URI mismatch**  
  Error from Google about redirect_uri usually means the value in Google Cloud (Authorized redirect URIs) does not exactly match what Supabase uses. For standard local that is `http://127.0.0.1:54321/auth/v1/callback`; for SSL local it is `https://api.local.wafflecamp.com/auth/v1/callback`. Ensure `SUPABASE_GOOGLE_REDIRECT_URI` in `.env` matches the mode you’re using and that the same URI is in Google Cloud.

- **“Supabase redirect not in allow list”**  
  Add your app’s post-login URL (e.g. `http://localhost:3000/auth/callback`) to `additional_redirect_urls` in `supabase/config.toml` and restart Supabase.

- **Google Sign-In works but admin “Connect Google” doesn’t (or vice versa)**  
  They use the same Client ID but different redirect URIs: Supabase uses `.../auth/v1/callback`; the app uses `.../api/auth/google/callback`. Both must be added in Google Cloud under the same OAuth client.
