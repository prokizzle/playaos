# Hostname-Based Portal Auth — Design

**Date:** 2026-03-07
**Status:** Ready for implementation

---

## Summary

Decouple portal authentication from Clerk org membership. Platform users authenticate as regular Clerk users (consuming the 10,000 user limit on Clerk free tier). Camp access is determined by hostname resolution + profile lookup in our DB, not by Clerk org membership. Clerk org membership (5 slots on free tier) is reserved for camp leadership only.

---

## Motivation

Clerk free tier limits:
- 10,000 monthly active users (regular users)
- 5 members per organization

Current architecture requires every portal user to be a Clerk org member, burning through the 5-slot org limit for all camp members. By moving to hostname-based auth, regular camp members consume only the 10,000 user pool, and the 5 org slots become a natural freemium constraint for leadership team size.

Upgrade path: Clerk Pro ($25/mo) removes the 5-member org limit, justified by first paying customers.

---

## Architecture

### Two Auth Layers

**Platform (root domain — `playaos.app`):**
- `requireConsoleAuth()` — unchanged, just needs Clerk `userId`
- Console access, camp creation, billing
- Users here are billable platform users

**Portal (subdomains — `{slug}.playaos.app`):**
- `requirePortalAuth()` — new function
- Resolves org from hostname via `resolveOrgFromHost()`
- Finds profile via `WHERE clerk_user_id = ? AND org_id = ?`
- Returns same shape as current `requireOrgContext()`
- Does NOT require Clerk org membership

### Auth Flow

1. User visits `waffles.playaos.app`, signs in with Clerk (no org membership required)
2. `requirePortalAuth()` reads hostname from `headers()`
3. Calls `resolveOrgFromHost(host)` to get the org
4. Queries `profiles` for `clerkUserId` + `orgId`
5. If profile found: return context (orgId, profileId, role, ability)
6. If no profile by clerkUserId: try email match (invite path), backfill `clerkUserId`
7. If no match at all: redirect to `/apply`

### Clerk Org Membership

Reserved for leadership (camp owner + admins invited during onboarding). Used for:
- Clerk Dashboard access
- Clerk org invitation flow

NOT required for portal access. The `clerkOrgId` field on `organizations` table stays for Clerk API calls but is no longer used for session-level auth.

---

## Member Association

### Path 1: Application (new members)
- User visits `{slug}.playaos.app/apply`, signs up with Clerk, submits application
- Admin approves, profile created with `clerkUserId` + `orgId` + role `member`
- No change from today except application flow no longer requires Clerk org membership

### Path 2: Invite (existing camp members)
- Admin adds member by email from portal
- Profile created with `email` + `orgId` + role `member`, `clerkUserId` is null
- When that person signs up on the platform and visits the subdomain, email match in `requirePortalAuth()` backfills `clerkUserId`

### Edge Case: Authenticated user, no profile in this camp
- `requirePortalAuth()` finds no profile for their `clerkUserId` in this org
- Checks email match (invite path) — if found, links and proceeds
- If no match: redirect to `/apply`

---

## Camp Switcher

Users can belong to multiple camps (multiple profile rows with the same `clerkUserId`).

**Data:** Query `profiles` joined with `organizations` for all orgs where `clerkUserId` matches.

**UI:** Dropdown in portal sidebar showing:
- Current camp (check mark)
- Other camps as links to `https://{slug}.playaos.app`
- "Browse all camps" link to `playaos.app/dashboard`

Switching camps = navigating to a different subdomain. Clerk session persists across subdomains (same root domain).

---

## Clerk Free Tier Math

| Resource | Limit | Usage |
|----------|-------|-------|
| Platform users | 10,000 MAU | All camp members + admins |
| Org members | 5 per org | Leadership team only |
| Camp members | Unlimited | Via `profiles` table, no Clerk org membership |

---

## Implementation Scope

### New Files
- `src/lib/auth/portal.ts` — `requirePortalAuth()` function
- Camp switcher component

### Modified Files
- `src/lib/auth/clerk.ts` — `requireClerkAuth()` stops requiring `orgId`; `requireOrgContext()` delegates to `requirePortalAuth()` for backward compat
- Portal layouts — add camp switcher

### Not Changing
- `requireConsoleAuth()` — already correct
- CASL abilities — same shape, same queries
- All server actions using `requireOrgContext()` — same return shape
- `resolveOrgFromHost()` — already exists
- Schema — no changes needed
- Middleware — already resolves org from hostname

### Key Detail
Server actions in Next.js App Router have access to `headers()`, so `requirePortalAuth()` can resolve the hostname internally. No need to pass orgId through the component tree.
