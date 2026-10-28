# Decision: Auth & Access Technical Approach

## Context
Implementing Auth & Access for Waffles & House Admin across web, Expo mobile, and Camp List OAuth.

## Decision
Use Supabase Auth (Google/Apple OAuth, magic link/OTP, email+password). Gate routes in `src/lib/supabase/middleware.ts` by JWT role (applicant/member/admin/super_admin). Resolve post-sign-in destination via a shared `resolveAuthDestination()` (`src/lib/auth/resolve-destination.ts`) used by the callback, password/OTP flows, and the login page; unregistered sign-ins go to `/auth/not-registered`. Scope data with RLS; use `createServiceClient()` only for admin/server bypass. Act as Camp List OAuth provider; authenticate mobile via `Authorization: Bearer <token>`.

## Rationale
One managed identity across all surfaces; RLS pushes authorization into the database. A single post-auth resolver keeps every sign-in method consistent.

## Alternatives Considered
- **Clerk/Auth0** — additional vendor; Supabase Auth integrated with RLS.
- **NextAuth** — less tied to Supabase RLS/session model.
- **Custom JWT/session backend** — more infrastructure and risk.

## Member shift read boundary

The member shift adapter must fail profile, annual-travel and signup reads explicitly. Missing
annual rows remain valid, but query errors must not become permissive eligibility or empty signup
state. This is an application of the existing authenticated API/error boundary, not an auth change.

## Outcomes
- 2026-10-21: Legacy Apple notifications use service-only session revocation and valid profile status; provider activation remains a separate rollout gate. See [decision 020](020-legacy-apple-revocation.md).
- 2026-10-18: Successful document signing invalidates the parent `/(portal)/member` layout as well as
  the documents page. The persistent layout owns the onboarding document gate, which may
  be displayed on any member route. Page-only invalidation leaves that gate outside the
  mutation's refresh boundary. Member identity and signature requirements are unchanged.

- 2026-10-18: The member shell recognizes both admin roles when rendering its local Admin Panel link, including while onboarding is incomplete. This changes navigation only; admin routes retain their permission checks.

- 2026-10-18: OAuth-client onboarding does not collect or write passwords through the legacy
  Supabase client. It links to existing PlayaOS account settings in a separate tab; explicit
  Continue records only dismissal of the optional onboarding prompt. Direct calls to the old
  password action fail with an account-settings instruction before touching legacy auth.
  Legacy password setup is unchanged. This follows the existing account-settings link-out.

- Directory pagination is validated before backend dispatch, using the existing Zod/API error
  pattern. Invalid input returns 400; valid limits retain the 100-row cap. Legacy directory pages
  use profile ID to break name ties. Directory feature intent is unchanged; mobile filters and
  safe detail reads remain migration prerequisites.
- Available/assigned shift reads preserve verified member domains and canonical IDs. Legacy
  profile, annual-travel and signup lookup errors now fail explicitly rather than becoming empty
  signup state or unrestricted eligibility. Native mobile auth remains inactive.

- WAF-380 profile adapter parity retains authenticated member Bearer access while moving canonical
  reads/writes through the PlayaOS facade (ADR-085/086/103 in playa-os). Member selection is bound
  to verified profile identity; canonical year selection is delegated to the active-year API. Profile
  and return-trip edits remain partial, and authentication/API failures never retry legacy storage.
  This does not activate native mobile OAuth or certify the remaining mobile contracts.

## Related
- [Pattern: Cache invalidate only](../knowledge/patterns/cache-invalidate-only.md)
- [Project Intent](../intent/project-intent.md)
- [Feature: Auth & Access](../intent/feature-auth-access.md)
- [Decision: Tech Stack](001-tech-stack.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Accepted

## Canonical member API role boundary — 2026-10-28

`authenticatePlayaosApi` requires a verified member/admin/super_admin role by default, before a member operation reaches domain services. Application, identity/profile, preferences, notification settings, inbox and device endpoints explicitly request account access so applicants can complete their own flows. Admin checks remain mandatory independently of account access. A real shelter-join route regression rejects applicant/unknown bearer identities before domain or service-client effects and preserves member/admin behavior. Legacy authentication and the production freeze are unchanged.
