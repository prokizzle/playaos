# Remove Dead Admin Code Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Delete ~9,000 lines of unreachable admin code, simplify auth, and route admin notifications to the web portal.

**Architecture:** Admin routes are already disabled via feature flag. We extract reusable packing types, delete all admin code, simplify the auth system (remove activeView toggle), and update notification routing so admin categories open the web portal via `openUrl()`.

**Tech Stack:** React Native, Expo Router, Zustand, React Native Paper, TanStack Query

**Spec:** `docs/superpowers/specs/2026-04-12-remove-admin-code-design.md`

---

## Task 1: Extract Packing Types

**Files:**
- Create: `types/packing.ts`
- Modify: `hooks/use-packing.ts`, `components/packing-item-card.tsx`, `components/need-list-card.tsx`, `components/custom-packing-item-card.tsx`

- [ ] **Step 1: Create `types/packing.ts`**

```typescript
export interface PackingCategory {
  id: string;
  name: string;
  sortOrder: number;
}

export interface PackingItem {
  id: string;
  categoryId: string;
  name: string;
  priority: string;
  notes?: string;
  sortOrder: number;
}

export interface MemberPackingStatus {
  itemId: string;
  status: string;
  memberNotes?: string;
}

export interface CustomPackingItem {
  id: string;
  name: string;
  status: string;
  year: number;
}

export interface PackingListResponse {
  categories: PackingCategory[];
  items: PackingItem[];
  memberStatuses: Map<string, MemberPackingStatus>;
  customItems: CustomPackingItem[];
}
```

- [ ] **Step 2: Update imports in member code**

In each of these files, change the import from `@/types/admin` to `@/types/packing`:

- `hooks/use-packing.ts`: `import type { CustomPackingItem, MemberPackingStatus, PackingListResponse } from '@/types/packing';`
- `components/packing-item-card.tsx`: `import type { MemberPackingStatus, PackingItem } from '@/types/packing';`
- `components/need-list-card.tsx`: `import type { PackingItem } from '@/types/packing';`
- `components/custom-packing-item-card.tsx`: `import type { CustomPackingItem } from '@/types/packing';`

- [ ] **Step 3: Verify**

Run: `npx tsc --noEmit`
Expected: Pass (packing types correctly extracted).

- [ ] **Step 4: Commit**

```bash
git add types/packing.ts hooks/use-packing.ts components/packing-item-card.tsx components/need-list-card.tsx components/custom-packing-item-card.tsx
git commit -m "refactor: extract packing types from admin types to types/packing.ts"
```

---

## Task 2: Delete All Admin Code

**Files:** Delete ~50 files

- [ ] **Step 1: Delete admin routes, components, hooks, queries, types, tests, and feature flags**

```bash
# Routes
rm -rf app/\(admin\)/

# Components
rm -rf components/admin/

# Hooks
rm hooks/use-admin-applications.ts hooks/use-admin-dashboard.ts hooks/use-admin-inventory.ts hooks/use-admin-tasks.ts

# Queries
rm lib/queries/admin-dashboard.ts

# Types (packing types already extracted)
rm types/admin.ts types/admin-dashboard.ts

# Feature flags
rm lib/feature-flags.ts

# Tests
rm __tests__/types/admin.test.ts __tests__/hooks/use-admin-dashboard.test.ts __tests__/hooks/use-admin-hooks.test.ts __tests__/hooks/use-admin-inventory.test.ts __tests__/lib/queries/admin-dashboard.test.ts __tests__/lib/queries/admin-dashboard-fallbacks.test.ts
```

- [ ] **Step 2: Remove admin coverage exclusions from vitest.config.ts**

In `vitest.config.ts`, remove these lines from the `coverage.exclude` array:
- `'types/admin-dashboard.ts'`

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "chore: delete all unreachable admin code (~9,000 lines)

Removes: 13 routes, 29 components, 4 hooks, 1 query file,
2 type files, 6 test files, 1 feature flag file.
All code was behind ADMIN_ROUTES_DISABLED=true and unreachable."
```

---

## Task 3: Simplify Auth System

**Files:**
- Modify: `types/auth.ts`, `stores/auth-store.ts`, `components/auth-gate.tsx`, `app/(member)/settings/index.tsx`, `app/(member)/_layout.tsx`, `components/member/profile/profile-screen-content.tsx`

- [ ] **Step 1: Remove `AdminView` from `types/auth.ts`**

Delete line 3: `export type AdminView = 'admin' | 'member';`

- [ ] **Step 2: Simplify `stores/auth-store.ts`**

Remove from the interface and implementation:
- `activeView: AdminView` from `AuthState` interface
- `toggleAdminView: () => void` from `AuthState` interface
- `activeView: 'admin' as AdminView` from `initialState`
- The `toggleAdminView` implementation (lines 113-116)
- The `AdminView` import from `@/types/auth`

The import line becomes:
```typescript
import { parseUserRole, type UserRole } from '@/types/auth';
```

- [ ] **Step 3: Simplify `components/auth-gate.tsx`**

Remove:
- `import { ADMIN_ROUTES_DISABLED } from '@/lib/feature-flags';` (file deleted)
- All references to `ADMIN_ROUTES_DISABLED` in the routing logic
- All references to `activeView` — admins always see member portal now
- Simplify the auth routing: admins go to `(member)` routes, same as members

- [ ] **Step 4: Simplify `app/(member)/_layout.tsx`**

Change the gate bypass logic from:
```typescript
const activeView = useAuthStore((s) => s.activeView);
const bypassGates = (role === 'admin' && activeView === 'member') || role === 'applicant';
```
To:
```typescript
const bypassGates = role === 'admin' || role === 'applicant';
```

Remove the `activeView` selector.

- [ ] **Step 5: Remove admin toggle from settings**

In `app/(member)/settings/index.tsx`:
- Remove `import { ADMIN_ROUTES_DISABLED } from '@/lib/feature-flags';`
- Remove the `activeView` selector and `toggleAdminView` usage
- Remove the "Switch to Admin/Member view" toggle button JSX block (the one wrapped in `!ADMIN_ROUTES_DISABLED && role === 'admin'`)

- [ ] **Step 6: Simplify profile screen**

In `components/member/profile/profile-screen-content.tsx`:
- Remove the `activeView` selector
- Remove the admin-specific detail section (the block conditioned on `role === 'admin' && activeView === 'admin'`)

- [ ] **Step 7: Verify**

Run: `npx tsc --noEmit`
Expected: Pass. All admin references removed.

Run: `npm test`
Expected: Pass (admin tests deleted, member tests unaffected).

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "refactor: simplify auth system — remove activeView toggle and admin route guards

Admins always see member portal now. No admin routes exist in mobile."
```

---

## Task 4: Admin Notifications → Web Portal

**Files:**
- Modify: `lib/notifications.ts`, `app/(member)/inbox.tsx`

- [ ] **Step 1: Update CATEGORY_ROUTES in `lib/notifications.ts`**

Add the portal base URL constant at the top (after imports):
```typescript
const ADMIN_PORTAL_BASE = process.env.EXPO_PUBLIC_ADMIN_BASE_URL || 'https://app.wafflecamp.com';
```

Update the admin categories in `CATEGORY_ROUTES`:
```typescript
new_applicant_notification: `${ADMIN_PORTAL_BASE}/admin/applications`,
interviewer_assigned: `${ADMIN_PORTAL_BASE}/admin/applications`,
```

Update the tap handler to detect HTTP URLs:
```typescript
const route = CATEGORY_ROUTES[category];
if (route) {
  if (route.startsWith('http')) {
    void openUrl(route);
  } else {
    router.push(route as any);
  }
}
```

Add `import { openUrl } from '@/lib/browser';` if not already imported.

- [ ] **Step 2: Update inbox tap handler in `app/(member)/inbox.tsx`**

The inbox imports `CATEGORY_ROUTES` from `lib/notifications.ts`. Update the `handlePress` callback to detect HTTP URLs:

```typescript
const handlePress = useCallback(
  (notification: Notification) => {
    if (notification.readAt === null) {
      markRead.mutate(notification.id);
    }
    const route = CATEGORY_ROUTES[notification.category];
    if (route) {
      if (route.startsWith('http')) {
        openUrl(route).catch(() => {});
      } else {
        router.dismiss();
        requestAnimationFrame(() => {
          router.push(route as any);
        });
      }
    }
  },
  [markRead],
);
```

Add `import { openUrl } from '@/lib/browser';` to the imports.

- [ ] **Step 3: Update notification test**

In `__tests__/lib/notifications.test.ts`, update or add a test for the admin category routing to web portal. The shift_reminder test already uses `/(member)/index`. Add a test for `new_applicant_notification` → calls `openUrl` instead of `router.push`.

- [ ] **Step 4: Verify**

Run: `npm test`
Expected: All tests pass.

- [ ] **Step 5: Commit**

```bash
git add lib/notifications.ts 'app/(member)/inbox.tsx' __tests__/lib/notifications.test.ts
git commit -m "feat: route admin notification taps to web portal via openUrl"
```

---

## Task 5: Final Cleanup & Verification

- [ ] **Step 1: Fix orphaned imports**

Run `npx tsc --noEmit` and fix any remaining imports that reference deleted files.

Common ones to check:
- Any file importing from `@/lib/feature-flags`
- Any file importing from `@/types/admin` (should be `@/types/packing` now)
- Any file importing from `@/types/admin-dashboard`
- Any file importing `AdminView` from `@/types/auth`

- [ ] **Step 2: Run full test suite**

Run: `npm test`
Expected: All tests pass.

- [ ] **Step 3: Run lint**

Run: `npm run lint:fix && npm run lint`
Expected: Clean.

- [ ] **Step 4: Verify line count reduction**

Run: `git diff --stat develop`
Expected: Significant net deletion (should show ~9,000+ lines removed).

- [ ] **Step 5: Commit any fixes**

```bash
git add -A
git commit -m "chore: fix orphaned imports and lint after admin code removal"
```
