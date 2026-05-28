# ADR-028: Platform console subdomain — `app.` → `console.`

**Status**: Accepted (migration staged; cutover gated on rollout below)
**Date**: 2026-05-28

## Context

The platform app (`apps/platform`, Vercel project `playa-os-platform`) is served at `app.playaos.app`. `app.` is a standard SaaS convention, but here it is a semantic mismatch: the end-user "app" is the **camp portal** (`{slug}.playaos.app`) where members actually work; `app.playaos.app` is the **org/account management console** for owners/super_admins (org creation, settings, admins, integrations, billing — see the org-settings → platform migration, PLA-659). Labeling the meta/admin console "app" while the real app lives elsewhere is confusing, and `app.playaos.app` reads redundantly. `console.playaos.app` names the surface for what it is.

The platform host is currently hardcoded as `app.${BASE_DOMAIN}` in many places:

- `src/proxy.ts` (≈4 sites — platform-host detection + redirects)
- `src/lib/org-context.ts` and `packages/portal-auth/src/org-context.ts` (`resolveOrgFromHost` treats `app.` as a reserved non-org host)
- `apps/auth/src/lib/host-url.ts` (`platformHostUrl`) and `apps/auth/src/lib/post-auth-destination.ts` (platform-capable users routed to the platform host)
- `src/lib/auth/flags.ts`, `apps/platform/next.config.ts`
- Reserved-subdomain sets in **4 files**: `src/lib/org-context.ts`, `packages/portal-auth/src/org-context.ts`, `apps/portal/src/lib/login-redirect.ts`, `apps/platform/src/app/orgs/new/actions.ts`

So the cost of the rename is real, and the scatter is itself a smell.

## Decision

1. **Rename the platform console host to `console.playaos.app`.** Keep `app.playaos.app` working as a permanent **301 redirect** to `console.` so existing bookmarks, emails, and OAuth links don't break.
2. **Centralize the platform host** behind one helper instead of hardcoding `app.${BASE_DOMAIN}` in ~7 places. Introduce `getPlatformHost()` / `PLATFORM_HOST` in a shared module — initialized to the **current** value `app.${BASE_DOMAIN}` in Phase 0 (pure refactor), then flipped to `console.${BASE_DOMAIN}` in Phase 2. Every site that derives or compares the platform host imports it, so the flip is a one-line change.
3. **Reserve both** `console` and `app` as non-org subdomains (in all 4 reserved sets) so no camp can claim either.

`console.playaos.app` chosen over `platform.` / `accounts.` / `admin.` (`admin.` is already reserved and reads as in-app admin) — "console" is the clearest, most conventional name for an org-management console.

## Migration plan (phased — non-breaking)

**Phase 0 — centralize (no behavior change).** Add `getPlatformHost()`/`PLATFORM_HOST` **initialized to the current value `app.${BASE_DOMAIN}`** (no behavior change) to a shared module (e.g. `packages/shared` or `src/lib`). Replace every hardcoded `app.${BASE_DOMAIN}` (proxy.ts ×4, both `org-context.ts`, `host-url.ts`, `post-auth-destination.ts`, `flags.ts`, `apps/platform/next.config.ts`) with the helper. Add `console` to the 4 reserved-subdomain sets (keep `app` reserved too). Ship + verify nothing regresses (the value is still `app.` until Phase 2 flips the constant — so this phase is pure refactor).

**Phase 1 — infra: stand up `console.`.**
- DNS: add `console.playaos.app` → the `playa-os-platform` Vercel project.
- Vercel: add `console.playaos.app` as a domain on `playa-os-platform`; keep `app.playaos.app` attached.
- Clerk dashboard: add `console.playaos.app` to allowed origins / redirect URLs (alongside `app.`).
- Supabase Auth: add `https://console.playaos.app/...` to the redirect-URL allowlist (alongside `app.`). The auth cookie domain is already `.playaos.app`, so sessions are shared with `console.` automatically — **no cookie change needed** (this is what makes the rename feasible without re-login).

**Phase 2 — flip the constant.** Set `PLATFORM_HOST = console.${BASE_DOMAIN}` and `NEXT_PUBLIC_APP_URL=https://console.playaos.app` (marketing project + any platform env). `NEXT_PUBLIC_*` are build-time inlined → redeploy the affected projects. After this, the app routes platform-capable users to `console.`, and `resolveOrgFromHost` treats `console.` as the platform host.

**Phase 3 — redirect `app.` → `console.`.** Add a permanent 301 from `app.playaos.app/*` → `console.playaos.app/*` (Vercel redirect or middleware). Keep it indefinitely. Update docs/CLAUDE.md/marketing links to `console.`.

## Rollback

Each phase is independently revertible. Phase 0 is a no-op refactor. If Phase 2/3 misbehave, revert the constant + env to `app.` and drop the 301 — `app.` was never detached, so the platform keeps serving there. The shared cookie domain means no session loss either direction.

## Consequences

### Good
- The console's URL matches its role; `app.` no longer mislabels the admin surface.
- Platform host is centralized — future host changes are one line, not 7.
- Both `console` + `app` reserved; redirect preserves all existing links.

### Bad / costs
- Touches auth-sensitive host logic (proxy, org-context, auth-app routing) — the class of code behind prior prod redirect loops; must be verified carefully per phase.
- `NEXT_PUBLIC_*` rebuilds across projects; Clerk + Supabase dashboard config changes (manual, outside the repo).
- A permanent `app.→console.` redirect is long-lived surface to keep.

## Related

- PLA-659 (org settings → platform migration) — the work that sharpened the role mismatch.
- CLAUDE.md app-URL env gotchas (`NEXT_PUBLIC_APP_URL`, build-time inlining) + the cross-subdomain session/redirect-loop notes.
