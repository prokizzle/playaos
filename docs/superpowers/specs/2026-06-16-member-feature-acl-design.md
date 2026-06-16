# Member-Feature ACL — Design

Admin-controlled toggles for which member-facing features appear in the member
sidebar nav and are reachable via their routes. Per-org, admin-managed.

## Decisions

- **Toggleable set:** all member features EXCEPT always-on core (`dashboard`,
  `profile`, `settings`, and the `onboarding` gates). ~15 toggleable: shifts,
  shelter, bikes, directory, documents, meetings, commitments, payments,
  pay-dues, pay-rv-fees, packing, checklist, important-dates, referrals, playa,
  marketplace.
- **Default:** absent setting = **enabled** (preserves current behavior; nothing
  changes until an admin turns a feature off).
- **Enforcement:** disabled feature is hidden from the sidebar AND its route is
  blocked server-side — direct navigation `307`-redirects to `/member/dashboard`.
- **Who controls:** any `admin` or `super_admin` (`requireAdminContext`).
- **Storage:** reuse `camp_settings` `(org_id, key)` — one boolean key per
  feature. No schema change.

## Architecture

### 1. Registry — `packages/portal-data/src/settings/member-features.ts`
Single declarative source of truth:
```ts
export interface MemberFeature {
  key: string;          // stable id, e.g. "shifts"
  label: string;        // "Shifts"
  group: string;        // "Camp" | "Payments" | "Resources"
  pathPrefix: string;   // "/member/shifts"
}
export const MEMBER_FEATURES: readonly MemberFeature[];
export type MemberFeatureAccess = Record<string, boolean>; // key -> enabled
```
Core routes are absent from the registry, so they are never gated.

Pure helpers (unit-tested, no IO):
- `featureKeyForPath(pathname): string | null` — longest-matching `pathPrefix`,
  else `null` (core/unknown → always allowed).
- `isPathAllowed(access, pathname): boolean` — `true` unless the path maps to a
  registered feature whose access is explicitly `false`.

### 2. Storage helpers — `packages/portal-data/src/settings/member-features-store.ts`
- `getMemberFeatureAccess(orgId): Promise<MemberFeatureAccess>` — reads
  `member_feature.<key>` keys; **missing = true**. No auth (server-read).
- `setMemberFeatureAccess(orgId, partial): Promise<{ error?: string }>` —
  upserts each provided key against the `(org_id, key)` composite PK; value
  `"true"|"false"`.

Key namespace: `member_feature.<key>` (e.g. `member_feature.shifts`).

### 3. Admin settings page — `/admin/settings/member-features`
- `page.tsx` (server): `requireAdminContext()` → `getMemberFeatureAccess(orgId)`
  → render `<MemberFeatureToggles>` grouped by `MemberFeature.group`.
- `member-feature-toggles.tsx` (client): a checkbox per feature; on change calls
  the server action and `router.refresh()`.
- `actions.ts` (`"use server"`): `updateMemberFeatureAccess(partial)` →
  `requireAdminContext()` re-check → `setMemberFeatureAccess` → `invalidate.*` →
  `{ success, error }`.
- Add a "Member Features" item to the admin Settings nav section.

### 4. Member-side enforcement — `apps/portal/src/app/member/layout.tsx`
The layout already runs `requireOrgContext()` and the onboarding gates. Add:
- Load `access = getMemberFeatureAccess(orgId)` (one query, alongside existing
  reads).
- Read the request pathname from the `x-pathname` header (set by middleware).
- If `!isPathAllowed(access, pathname)` → `redirect("/member/dashboard")`. Placed
  with the gate checks, so it cannot be bypassed by direct URL.
- Pass `access` to `<MemberNav access={access} />`.

### 5. Middleware — `apps/portal/src/middleware.ts`
Forward the request pathname to server components via an `x-pathname` request
header (Next layouts don't receive the pathname otherwise). No DB access in
middleware.

### 6. Member nav — `apps/portal/src/components/member-nav.tsx`
`MemberNav` accepts `access: MemberFeatureAccess`. Filter each section's items:
drop any item whose `href` maps (via `featureKeyForPath`) to a disabled feature.
Core items (no registry match) always render.

## Independence / gate interaction

The ACL is independent of the onboarding **document gate**. Disabling the
`documents` feature only hides the browseable documents list/route; if a member
still has an unsigned *required* document, the existing onboarding document gate
in `member/layout.tsx` still fires (compliance ≠ feature visibility).

## Testing

- Pure helpers: `featureKeyForPath` (prefix matching, core → null), `isPathAllowed`
  (default-enabled, explicit-false), registry integrity (unique keys, every
  pathPrefix under `/member/`).
- `getMemberFeatureAccess` defaulting (missing key → true) via mocked db.
- Admin action: access re-check (non-admin throws), happy path calls setter +
  invalidate.
- Nav filter: disabled feature item omitted; core items always present.

## Files

New:
- `packages/portal-data/src/settings/member-features.ts` (+ `.test.ts`)
- `apps/portal/src/app/admin/settings/member-features/{page.tsx,member-feature-toggles.tsx,actions.ts}` (+ action test)

Edited:
- `apps/portal/src/components/member-nav.tsx`
- `apps/portal/src/app/member/layout.tsx`
- `apps/portal/src/middleware.ts`
- admin nav data (Settings section link)
- `@/lib/cache` invalidate (new `memberFeatures` entry if needed)

## Out of scope

- Per-member or per-role member ACL (this is per-org, all members).
- Toggling core routes (dashboard/profile/settings/onboarding).
- A dependency graph between features (each toggle is independent).
