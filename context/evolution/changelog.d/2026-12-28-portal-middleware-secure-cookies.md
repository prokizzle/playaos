### Portal middleware writes shared auth cookies Secure (playa-ffdcv)

`apps/portal/src/middleware.ts` had its own copy of the Supabase cookie options that never set `secure` and kept any port in `BASE_DOMAIN`. Because the middleware is the main writer of refreshed session cookies, every refresh on `{slug}.playaos.app` rewrote the shared `.playaos.app` cookies without Secure, undoing apps/auth's policy (PKCE verifier loss, PLAYAOS-AUTH-2..5). It now uses `apps/portal/src/lib/supabase-env.ts`, and the org-host check strips a dev port from `BASE_DOMAIN`.
