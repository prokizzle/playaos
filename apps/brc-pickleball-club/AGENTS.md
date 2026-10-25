# Black Rock City Pickleball Club app

This app preserves the public BRC site and its existing portal/integration foundation from `feeling-mindful/brcpickleballclub-com`. Read root `CLAUDE.md`, `context/intent/feature-camp-websites.md` and ADR-120 first. Original architecture and project-specific rules are retained in `docs/imported-guidance/CLAUDE.md`; root Git/workspace guidance supersedes its standalone/Graphite instructions.

## Commands
- Install from workspace root: `pnpm install`.
- Dev: `pnpm --filter @playa-os/brc-pickleball-club dev` (:3300).
- Build dependencies: `pnpm --filter @playa-os/brc-pickleball-club build:dependencies`.
- Build: `pnpm --filter @playa-os/brc-pickleball-club build`.
- Typecheck: `pnpm --filter @playa-os/brc-pickleball-club typecheck`.
- Lint: `pnpm --filter @playa-os/brc-pickleball-club lint` (existing ESLint configuration).
- Test: `pnpm --filter @playa-os/brc-pickleball-club test` (isolated Vitest, app-local aliases, maxWorkers2). CI invokes this runner. Heavy validation uses the root machine resource wrapper.

## Current integration
- Read [ADR-121](../../docs/decisions/121-brc-current-oauth-and-member-identity.md) and [integration audit](docs/plans/playaos-api-integration.md). Imported guidance describes the retired IdP; current OAuth uses `/oauth/{authorize,token,logout}` and server PKCE.
- `resolveMemberClaims()` resolves a profile through `withMember(accessToken).members.get("me")`; `claims.profileId` is a camp profile ID, never the auth subject. Session guards expose `ctx.client`, bound to that request.
- Middleware refreshes refreshable tokens within 60 seconds of expiry and retries an initial identity 401 once after refresh. It never retries 403/404 or an already refreshed token; guard expiry remains strict and still-valid tokens without refresh credentials are admitted until actual expiry.
- Identity reads have a 10-second timeout. Network/timeouts/upstream outages fail closed as retryable unavailable errors, not missing sessions; middleware and refresh/callback routes return 503 with Retry-After and preserve encrypted cookies (including newly rotated tokens). Explicit invalid tokens and unknown camp membership remain denied.
- Session/transaction cookies are authenticated encrypted values; old unsealed cookies require a new sign-in. `PLAYAOS_SESSION_SECRET` and exact callback configuration must be provisioned before deployment. Do not claim production readiness from unit tests alone.

## Boundaries and preservation
- Keep public routes, branding, interest-form pipeline and existing email/donation integrations stable during the repository move. Portal/auth modernization is follow-up work, not implied complete by import.
- Consume supported API/auth/UI packages through `@playaos/*` workspace references; no internal DB or portal-data imports.
- Keep server-only API credentials out of browser bundles. Existing member/admin routes must preserve authenticated identity, tenant binding and role checks.
- `"use server"` files export only async functions; shared form values/types live in sibling modules. Check installed Next.js docs before changing framework behavior.
- Preserve safe JSON-LD escaping, inbound webhook signature verification and explicit downstream failure observability.
- The existing `brcpickleballclub-com` Vercel project retains environments, domains and rollback deployments. Never commit local environment files or send real email as part of a smoke test.
- Load/add app feature intent before building new portal behavior and update root/app Context Mesh after changes.


## Member contract boundary

- Member journeys use the request guard's ctx.client and API-resolved profile ID;
  self-profile, dashboard/bootstrap, document signatures and directory-safe reads
  must not fall back to global-key private member calls.
- Annual adapters use lib/playaos/member-context.ts configured-year checks. Directory
  reads are season-independent; keep safe API projections and consent semantics.
- Profile/photo/preferences and document/dues views consume shared public components.
  Preserve existing shift self-action dispatch; binding the old signup helper selects
  the admin assignment route. See context/intent/feature-member-portal.md.
- Do not equate this source adoption with authenticated release acceptance; the
  deployment/credential/rollback work remains tracked separately.

## Administrator contract boundary

- Independently call getSession in each administrator action; use its bound client
  and API profile ID. Read the verified configured year through admin-context.
- Prefer typed admin list/detail/activity contracts; never enrich each list row
  with a private member read or turn outages into empty settings or zero dues.
- Use the host invalidate helper from @/lib/cache. Shared record controllers span
  mutations and accepted canonical reads; retries must not replay writes.
- Scheduling uses its API-resolved interviewer record and actual active booking
  link IDs. Provider setup remains a release prerequisite, not an invented default.

## Public applications and historical records

- Read [ADR-123](../../docs/decisions/123-brc-application-receipts-and-reconciliation.md)
  and [public application intent](context/intent/feature-public-applications.md).
- Preserve the typed versioned `custom_fields.brc` answers. Never fabricate
  birthdays, consent, availability or a surname the form did not collect.
- Save through the public application receipt contract before optional delivery.
  Only explicit fresh receipts may start mail or SheetDB writes; replays and
  unknown outcomes must not repeat them.
- The administrator reconciliation report is read-only. Preserve duplicate rows,
  candidate-match ambiguity and unknown historical years. SheetDB remains retained;
  never replay live submission notifications to migrate old records.
