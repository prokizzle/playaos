# Org Identity & Settings at the platform level — design

**Date:** 2026-05-28
**Status:** Approved (brainstorming)
**Scope:** Slice 2 of moving org-level administration from the camp portal to the platform console. Covers **org identity, branding, plan display, custom domain, and sign-in options** at `/orgs/[orgId]/settings`. Admin/account management is Slice 1 (separate spec). Developer/API keys, integrations migration, and the audit mirror are later slices. Slug rename and danger-zone are explicitly deferred.

## Background

`apps/platform`'s `/orgs/[orgId]/settings` page is a stub (TODOs for name/slug/plan/branding/danger-zone). The `organizations` table already holds every field we need: `name`, `slug`, `description`, `tagline`, `logoUrl`, `heroUrl`, `plan`, `planExpiresAt`, `customDomain`, plus auth-screen branding (`authLogoUrl`, `authPrimaryColor`, `authLegalCopy`, `authCustomDomain`, `authShowPoweredBy`) and ownership (`ownerSupabaseUserId`).

The `orgs` tRPC router (`services/api/src/trpc/routers/orgs.ts`) has `create`, `saveCustomDomain`, and email-integration procedures — all `protectedProcedure` scoped to `ctx.orgId` (a single-org assumption from the caller's session). It has **no** general read (`getSettings`) or update (`updateSettings`) procedure. The portal edits branding (logoUrl/heroUrl/tagline/description) via a portal-side action today.

## Decisions (from brainstorming)

1. **In scope:** general settings (name, description, tagline), branding (logo/hero + the auth-page branding columns), plan (display-only), custom domain (general + auth), sign-in options (Google/Apple/passkeys toggles — per-org settings KV via `auth-sign-in.ts`; the social login providers are still configured in the Supabase dashboard, these are just the per-org enable flags). Migrates the portal `settings/auth` toggles.
2. **Slug:** **read-only** (display). Renaming breaks `{slug}.playaos.app` URLs, webhook URLs, and the reserved-subdomain list maintained in three files — deferred to its own spec.
3. **Danger zone:** **deferred** (delete org hits the `profiles` FK quirk and needs a transaction; transfer ownership reassigns the owner profile/super_admin) — own spec.
4. **Authz:** super_admin of the target org (self-service). PlayaOS-staff cross-org path deferred (consistent with Slice 1).
5. **Logo:** URL-paste (matches the existing portal form). File upload to Supabase Storage is out of scope.

## Approach

Add `orgs.getSettings` + `orgs.updateSettings` to the orgs tRPC router and reuse/extend `saveCustomDomain`; build the platform `/orgs/[orgId]/settings` UI (fill the stub); migrate the portal branding fields. (Not a separate `orgSettings` router — keep org mutations in `orgs`. Not platform→db server actions — that violates the platform→api-client + RLS pattern.)

## Components

### Platform UI — `/orgs/[orgId]/settings` (fill the stub)
- Server component loads settings via `orgs.getSettings`. Sections:
  - **General** — name, description, tagline; **slug rendered read-only**.
  - **Branding** — logoUrl, heroUrl; auth-page: authLogoUrl, authPrimaryColor (hex), authLegalCopy, authShowPoweredBy.
  - **Plan** — read-only `plan` + `planExpiresAt` (upgrade/billing out of scope).
  - **Custom domain** — general `customDomain` (via `saveCustomDomain`) + `authCustomDomain`.
  - **Sign-in** — Google / Apple / passkeys enable toggles (per-org KV via `auth-sign-in.ts`).
- Component-action prop pattern (forms receive API-backed actions for isolated tests).

### API — `orgs` tRPC router (extend)
- **`getSettings`** *(new)* — input `{ orgId }`; returns the identity/branding/plan/domain fields for that org.
- **`updateSettings`** *(new)* — input `{ orgId, name, description?, tagline?, logoUrl?, heroUrl?, authLogoUrl?, authPrimaryColor?, authLegalCopy?, authShowPoweredBy? }`; validates and updates `organizations`.
- **`saveCustomDomain`** — extend to take the target `orgId` + handle `authCustomDomain`.
- **`getSignInOptions` / `saveSignInOptions`** *(new)* — read/write the per-org Google/Apple/passkeys enable flags. **Refactor required:** `packages/portal-data/src/settings/auth-sign-in.ts` currently calls `getDefaultOrgId()` (single-org) — parameterize it to take the target `orgId`. Same target-`orgId` + super_admin check.
- **Authz change (the one non-trivial backend item):** these must operate on the **route's `orgId`**, not the caller's single `ctx.orgId`. Each verifies the caller is a **super_admin of that org** (look up the caller's profile in the target org; `ForbiddenError` otherwise). This generalizes the orgs router from single-org to platform multi-org.

## Data model

Identity/branding/plan/domain: **no schema change** — every field already exists on `organizations`.

**Sign-in options need a schema fix.** The toggles persist in `camp_settings`, whose primary key is `key` alone (not `(org_id, key)`) — so the same setting key can't be stored per-org (multi-tenant collision). A migration to a composite PK `(org_id, key)` (or a dedicated per-org auth-settings store) is required before per-org sign-in toggles work. This is the one schema change in Slice 2; ship it with the slice (post-pull regen + verify existing `camp_settings` callers still resolve by org).

## Data flow

Load (`getSettings`) → edit a section → `updateSettings` (or `saveCustomDomain`) → persist → re-load. Each mutation authorizes the caller against the target org first.

## Error handling

- **Validation:** `name` required (notNull); logo/hero/auth URLs must be http(s); `authPrimaryColor` a hex color; custom domain reuses the existing min/max.
- **Authz:** caller not a super_admin of the target org → `ForbiddenError`.
- **Not found:** unknown `orgId` → `NotFoundError`.

## Testing

- **API:** `getSettings`/`updateSettings` authorize against the target org (super_admin only) and persist the right fields; `saveCustomDomain` writes general + auth domain.
- **Platform UI:** each section form via actions-as-props (`vi.fn()`); slug renders read-only; plan renders read-only.

## Out of scope (separate specs)

- Slug / subdomain rename (URL + reserved-list impact).
- Danger zone — delete org / transfer ownership.
- Billing / plan upgrade.
- Logo file upload (URL-paste only here).
- Developer/API keys, integrations migration, security/audit (other migration slices).

## Constraints respected

- Reserved-subdomain list (3 files) untouched — no slug editing here.
- The single-org→multi-org authz generalization is contained to the new/extended orgs procedures; existing portal callers keep working (they still pass their own org).
- Platform mutates via the API layer, not direct db writes.
