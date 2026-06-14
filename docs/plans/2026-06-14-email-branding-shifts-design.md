# Email Provider Gating, Branding Migration, and Shifts Roster Design

**Date:** 2026-06-14  
**Status:** Approved

## Overview

Three related improvements to portal configuration and member tracking:

1. Email providers (transactional + campaigns) gated by org settings
2. Branding settings moved from portal to platform
3. Shifts roster uses actual configured shift types + org-level minimum quota

---

## 1. Email Provider Settings

### Two distinct email concerns

| Concern | What it does | Config level |
|---|---|---|
| Transactional | App notifications, status updates, payment receipts | Per-org, picks one provider |
| Campaigns | Mass email broadcasts, automation sequences | Per-org, gated by premium addon |

### Transactional email providers

Org selects one provider. Options:

| Provider | Credentials in `org_integrations.credentials` |
|---|---|
| PlayaOS default (shared SES) | None — uses platform env vars |
| PlayaOS provisioned SES | None — we create/manage identity in our AWS account |
| Resend | `{ apiKey }` |
| Brevo (transactional) | `{ apiKey }` |
| Custom SMTP | `{ host, port, secure, user, pass }` |

Falls back to PlayaOS default if no integration configured.

### Campaign email

Gated by plan (premium addon). When enabled, org picks a campaign provider. Only Brevo available now; PlayaOS native campaigns planned for future. Config stored either way so it persists when native campaigns ship.

### Schema change — `org_integrations`

Add `category` column:

```sql
ALTER TABLE org_integrations
  ADD COLUMN category text NOT NULL DEFAULT 'transactional';
```

Valid values: `'transactional'`, `'campaigns'`.

Org has at most one active record per category. Existing Resend/SMTP rows implicitly become `category = 'transactional'`.

### Code changes

- `packages/portal-data/src/email/providers/resolve.ts`: query `category = 'transactional'` integration, fall back to PlayaOS default if none active
- `sendBrevoEvent()` callers: check `category = 'campaigns'` integration for org before firing — skip silently if none or `isActive = false`
- Portal settings UI: two panels — Transactional (provider picker) + Campaigns (enable toggle + provider config)
- Campaign features in portal (broadcast pages, Brevo contact sync panel): hidden unless campaigns integration is active

---

## 2. Branding Settings → Platform

### Current state

`apps/portal/src/app/admin/settings/branding/` — full edit form writing to `organizations` table fields: `logoUrl`, `heroUrl`, `tagline`, `description`.

### Target state

- Edit form integrated into `apps/platform/src/app/orgs/[orgId]/settings/` (existing org settings page)
- Portal branding page becomes read-only display + link to platform console
- Portal sidebar loses the editable branding entry (or shows read-only link)

### Files affected

| File | Action |
|---|---|
| `apps/portal/src/app/admin/settings/branding/branding-form.tsx` | Move to platform |
| `apps/portal/src/app/admin/settings/branding/actions.ts` | Move to platform, swap `requireAdminContext()` → `requireOrgAccess()` |
| `apps/portal/src/app/admin/settings/branding/page.tsx` | Replace with read-only display |
| `apps/platform/src/app/orgs/[orgId]/settings/` | Branding form integrated into existing org settings page |

No schema changes. `organizations` table fields unchanged. Cache invalidation (`invalidate.settingsBranding()`) stays the same, called from platform.

---

## 3. Shifts Roster + Required Counts

### Two separate numbers

**Required workers per shift** — capacity for a specific shift event. How many workers are needed for that slot. Used in scheduling views to surface under-staffed shifts.

**Member minimum shifts** — org-level setting. Every member must complete at least N total shifts. Defaults to 0 (no minimum enforced).

### Schema changes

```sql
-- Capacity on shift events
ALTER TABLE shifts
  ADD COLUMN required_workers integer NOT NULL DEFAULT 1;

-- Org-level member quota
ALTER TABLE organizations
  ADD COLUMN min_member_shifts integer NOT NULL DEFAULT 0;
```

### `getMemberShiftQuotaStatus()` rewrite

Located in `packages/portal-data/src/shifts/utils.ts`.

New return shape:

```ts
interface MemberShiftQuotaStatus {
  totalCompleted: number;
  required: number;          // org.minMemberShifts
  isComplete: boolean;       // totalCompleted >= required || required === 0
  completedShiftTypes: Array<{ typeName: string; count: number }>;
}
```

Logic: count confirmed (non-cancelled) signups → compare against `org.minMemberShifts`.

### Roster display changes

| Before | After |
|---|---|
| S✓ / D✗ badges | `1 / 2 shifts` pill (green if complete) |
| Filter: `needs_service`, `needs_dinner` | Filter: `complete`, `incomplete` |
| Hardcoded waffle/dinner `quota_category` | Actual shift type names in tooltip/expand |

### Remove `quota_category`

`quota_category: "waffle" | "dinner" | null` was a workaround for the hardcoded logic. Remove from:
- `shift_types` form in `ManageShiftTypesDialog`
- Type definitions in `packages/portal-data/src/shifts/`
- Admin shifts page data queries

### Admin UI additions

- `ManageShiftTypesDialog`: no change needed (quota_category removed)
- Shift instance creation form: add `Required workers` number input (writes to `shifts.required_workers`)
- Org settings page: add `Minimum shifts per member` number input (writes to `organizations.min_member_shifts`)

---

## Implementation Order

1. DB migrations (2 SQL files: `org_integrations.category` and `shifts.required_workers` + `organizations.min_member_shifts` combined)
2. Shifts roster rewrite (self-contained, no other deps)
3. Branding move to platform
4. Email provider settings UI + gating logic

Each slice is independently shippable.
