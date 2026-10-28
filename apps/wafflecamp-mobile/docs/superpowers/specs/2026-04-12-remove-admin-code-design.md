# Remove Dead Admin Code + Payment Fixes

**Date:** 2026-04-12
**Status:** Approved
**Scope:** Delete ~9,000 lines of unreachable admin code, simplify auth, route admin notifications to web portal, include payment screen fixes

## Context

Admin routes are disabled via `ADMIN_ROUTES_DISABLED = true` in `lib/feature-flags.ts`. The auth-gate redirects all admins to the member portal. 13 admin route files, 29 admin components, 4 admin hooks, 1 query file, 2 type files, and 6 test files (~9,000 lines) are dead code — unreachable at runtime.

The mobile app is now **members + applicants only**. Admins use the mobile app as members and receive notifications that link to the web portal for admin actions.

This PR also includes payment screen fixes (routing "Make a Payment" to pay-dues, dues wizard adjustments).

## Phase 1: Extract Packing Types

**Why:** `types/admin.ts` contains both admin-only types AND member-facing packing types used by `hooks/use-packing.ts` and 3 packing components.

Create `types/packing.ts` with these types extracted from `types/admin.ts`:
- `PackingItem`
- `MemberPackingStatus`
- `CustomPackingItem`
- `PackingListResponse`

Update imports in:
- `hooks/use-packing.ts`
- `components/packing-item-card.tsx`
- `components/need-list-card.tsx`
- `components/custom-packing-item-card.tsx`

## Phase 2: Delete Admin Code

Delete entirely:
- `app/(admin)/` — 13 route files (entire directory tree)
- `components/admin/` — 29 files (entire directory tree)
- `hooks/use-admin-applications.ts`
- `hooks/use-admin-dashboard.ts`
- `hooks/use-admin-inventory.ts`
- `hooks/use-admin-tasks.ts`
- `lib/queries/admin-dashboard.ts`
- `types/admin-dashboard.ts`
- `types/admin.ts` (after packing types extracted)
- `__tests__/types/admin.test.ts`
- `__tests__/hooks/use-admin-dashboard.test.ts`
- `__tests__/hooks/use-admin-hooks.test.ts`
- `__tests__/hooks/use-admin-inventory.test.ts`
- `__tests__/lib/queries/admin-dashboard.test.ts`
- `__tests__/lib/queries/admin-dashboard-fallbacks.test.ts`
- `lib/feature-flags.ts`

## Phase 3: Simplify Auth System

### auth-gate.tsx
Remove all `ADMIN_ROUTES_DISABLED` references and admin route guards. The auth-gate no longer needs to redirect admins — there are no admin routes to redirect from. Simplify to: admins are treated as members.

### stores/auth-store.ts
Remove `activeView`, `AdminView`, `toggleAdminView`. Admins always see the member portal. Keep `role: 'admin'` as a valid role (needed for notification channel subscription and conditional UI).

### types/auth.ts
Remove `AdminView` type. Keep `UserRole` with `'admin'` as a valid value.

### app/(member)/settings/index.tsx
Remove the "Switch to Admin/Member view" toggle button and its `activeView` usage.

### app/(member)/_layout.tsx
Simplify gate bypass: admins always bypass onboarding gates (they're camp organizers). Change from `role === 'admin' && activeView === 'member'` to just `role === 'admin'`.

### components/member/profile/profile-screen-content.tsx
Remove the admin-specific detail section that only showed when `activeView === 'admin'`.

## Phase 4: Admin Notifications → Web Portal

### CATEGORY_ROUTES (lib/notifications.ts + inbox)

Admin-targeted notification categories should open the web portal instead of navigating to dead in-app routes:

```typescript
const ADMIN_PORTAL_BASE = process.env.EXPO_PUBLIC_ADMIN_BASE_URL || 'https://app.wafflecamp.com';

export const CATEGORY_ROUTES: Record<string, string> = {
  // Member routes (in-app navigation)
  application_approved: '/(applicant)/status',
  application_rejected: '/(applicant)/status',
  application_waitlisted: '/(applicant)/status',
  interview_invite: '/(applicant)/status',
  payment_confirmation: '/(member)/payments',
  payment_reminder: '/(member)/payments',
  payment_nudge: '/(member)/payments',
  shift_assignment_notification: '/(member)/index',
  shift_reminder: '/(member)/index',
  chat_group_invitation: '/(member)/index',
  admin_broadcast: '/(member)/index',
  shelter_invitation: '/(member)/shelter',
  // Admin routes (open web portal)
  new_applicant_notification: `${ADMIN_PORTAL_BASE}/admin/applications`,
  interviewer_assigned: `${ADMIN_PORTAL_BASE}/admin/applications`,
};
```

### Push tap handler (lib/notifications.ts)

Update the tap handler to detect HTTP URLs and call `openUrl()` instead of `router.push()`:

```typescript
const route = CATEGORY_ROUTES[category];
if (route) {
  if (route.startsWith('http')) {
    openUrl(route);
  } else {
    router.push(route as any);
  }
}
```

### Inbox tap handler (app/(member)/inbox.tsx)

Same pattern — detect HTTP URLs and open in browser instead of dismissing modal + pushing route.

## Phase 5: Cleanup & Verify

- Remove orphaned imports
- Run `npx tsc --noEmit` — fix any type errors from removed files
- Run `npm test` — remove/fix any tests that import deleted files
- Run `npm run lint` — fix formatting
- Update `vitest.config.ts` — remove admin coverage exclusions that reference deleted files

## Files Summary

### Delete (~50 files, ~9,000 lines)
- `app/(admin)/` (entire tree)
- `components/admin/` (entire tree)
- `hooks/use-admin-{applications,dashboard,inventory,tasks}.ts`
- `lib/queries/admin-dashboard.ts`
- `lib/feature-flags.ts`
- `types/admin-dashboard.ts`, `types/admin.ts`
- `__tests__/*admin*` (6 files)

### Create (1 file)
- `types/packing.ts` — extracted from `types/admin.ts`

### Modify (~8 files)
- `hooks/use-packing.ts` — update import path
- `components/packing-item-card.tsx` — update import path
- `components/need-list-card.tsx` — update import path
- `components/custom-packing-item-card.tsx` — update import path
- `components/auth-gate.tsx` — remove admin route guards
- `stores/auth-store.ts` — remove activeView
- `types/auth.ts` — remove AdminView
- `app/(member)/settings/index.tsx` — remove admin toggle
- `app/(member)/_layout.tsx` — simplify gate bypass
- `components/member/profile/profile-screen-content.tsx` — remove admin section
- `lib/notifications.ts` — admin categories → web portal URLs
- `app/(member)/inbox.tsx` — handle HTTP URLs in tap handler
- `vitest.config.ts` — remove admin coverage exclusions

### Already committed (payment fixes)
- `app/(member)/payments.tsx` — route Make a Payment to pay-dues
- `components/dues/overview-step.tsx` — dues wizard refinements
- `lib/state-machines/dues-wizard.ts` — wizard adjustments
- `__tests__/lib/state-machines/dues-wizard.test.ts` — test updates

## Testing

- Typecheck clean after all deletions
- All remaining tests pass (admin tests deleted, member tests unaffected)
- Manual: admin user signs in → sees member portal (no admin views)
- Manual: admin receives notification → tap opens web portal in browser
- Manual: admin in inbox → tap admin notification → opens web portal
- Manual: member notifications still work as before (in-app navigation)
- Manual: packing list features still work (types extracted correctly)
- Manual: settings no longer shows admin toggle
