# Cache Invalidation Centralization Design

**Date:** 2026-01-24
**Status:** Approved
**Scope:** Centralize revalidatePath() calls across all server actions

---

## Problem Statement

The codebase has scattered cache invalidation:
- `revalidatePath()` calls in 16 action files (45+ calls total)
- Path strings duplicated across files
- Multi-path invalidations repeated (e.g., payments invalidates 3 paths)
- Legacy paths (`/admin/members`) mixed with new paths (`/admin/profiles`)

**Goal:** Reduce cache invalidation coupling from 16 files to a single `lib/cache/` module.

---

## Design

### File Structure

```
lib/cache/
├── index.ts          # Re-exports everything
└── invalidate.ts     # All invalidation functions
```

### Invalidation Module (`lib/cache/invalidate.ts`)

```typescript
import { revalidatePath } from "next/cache";

export const invalidate = {
  // Member paths
  memberProfile: () => revalidatePath("/member/profile"),
  memberShelter: () => revalidatePath("/member/shelter"),
  memberShifts: () => revalidatePath("/member/shifts"),
  memberDocuments: () => revalidatePath("/member/documents"),

  // Admin paths
  adminProfiles: () => {
    revalidatePath("/admin/profiles");
    revalidatePath("/admin/members"); // Legacy path
  },
  adminApplications: () => revalidatePath("/admin/applications"),
  adminShelters: () => revalidatePath("/admin/shelters"),
  adminShifts: () => revalidatePath("/admin/shifts"),
  adminPods: () => revalidatePath("/admin/pods"),
  adminDocuments: () => revalidatePath("/admin/documents"),
  adminPayments: () => revalidatePath("/admin/payments"),
  adminEmail: () => {
    revalidatePath("/admin/email");
    revalidatePath("/admin/email/history");
  },

  // Settings
  settingsFees: () => revalidatePath("/admin/settings/fees"),
  settingsPricing: () => revalidatePath("/admin/settings/pricing"),
  settingsDiscounts: () => revalidatePath("/admin/settings/discounts"),
  settingsDates: () => revalidatePath("/admin/settings/dates"),
};
```

### Barrel Export (`lib/cache/index.ts`)

```typescript
export { invalidate } from "./invalidate";
```

---

## Migration Pattern

### Before

```typescript
import { revalidatePath } from "next/cache";

export async function updateProfile(formData: FormData) {
  // ... action logic ...
  revalidatePath("/member/profile");
}
```

### After

```typescript
import { invalidate } from "@/lib/cache";

export async function updateProfile(formData: FormData) {
  // ... action logic ...
  invalidate.memberProfile();
}
```

### Multi-path Actions

Before:
```typescript
revalidatePath("/admin/payments");
revalidatePath("/admin/profiles");
revalidatePath("/admin/members");
```

After:
```typescript
invalidate.adminPayments();
invalidate.adminProfiles(); // Handles both /admin/profiles and /admin/members
```

---

## Files to Migrate

| File | Invalidation Functions |
|------|----------------------|
| `member/profile/actions.ts` | `memberProfile` |
| `member/shelter/actions.ts` | `memberShelter` |
| `member/shifts/actions.ts` | `memberShifts` |
| `member/documents/actions.ts` | `memberDocuments` |
| `admin/members/actions.ts` | `adminProfiles` |
| `admin/applications/actions.ts` | `adminApplications` |
| `admin/shelters/actions.ts` | `adminShelters` |
| `admin/shifts/actions.ts` | `adminShifts` |
| `admin/pods/actions.ts` | `adminPods` |
| `admin/documents/actions.ts` | `adminDocuments` |
| `admin/payments/actions.ts` | `adminPayments`, `adminProfiles` |
| `admin/email/actions.ts` | `adminEmail` |
| `admin/settings/fees/actions.ts` | `settingsFees` |
| `admin/settings/pricing/actions.ts` | `settingsPricing` |
| `admin/settings/discounts/actions.ts` | `settingsDiscounts` |
| `admin/settings/dates/actions.ts` | `settingsDates` |

---

## Testing

```typescript
// lib/cache/invalidate.test.ts
import { describe, it, expect, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { revalidatePath } from "next/cache";
import { invalidate } from "./invalidate";

describe("invalidate", () => {
  it("memberProfile calls correct path", () => {
    invalidate.memberProfile();
    expect(revalidatePath).toHaveBeenCalledWith("/member/profile");
  });

  it("adminProfiles calls both paths", () => {
    invalidate.adminProfiles();
    expect(revalidatePath).toHaveBeenCalledWith("/admin/profiles");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/members");
  });

  it("adminEmail calls both paths", () => {
    invalidate.adminEmail();
    expect(revalidatePath).toHaveBeenCalledWith("/admin/email");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/email/history");
  });
});
```

---

## Benefits

- **Centralized paths:** Path strings defined once
- **Encapsulated multi-path:** `adminProfiles()` and `adminEmail()` handle multiple paths
- **Legacy path handling:** Remove `/admin/members` in one place when ready
- **IDE support:** Autocomplete for available invalidations
- **Extensible:** Easy to add logging/metrics later

---

## CLAUDE.md Updates

After implementation, add to CLAUDE.md:

```markdown
## Cache Invalidation
- Use `invalidate.*` from `@/lib/cache` instead of direct `revalidatePath()` calls
- Multi-path invalidations are encapsulated (e.g., `invalidate.adminProfiles()` handles legacy paths)
```
