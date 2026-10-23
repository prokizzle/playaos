# Cache Invalidation Centralization Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Centralize all `revalidatePath()` calls into a single `lib/cache/` module with domain-specific functions.

**Architecture:** Create an `invalidate` object with methods for each domain (memberProfile, adminShifts, etc.). Each method calls `revalidatePath()` with the appropriate path(s). Migrate 16 action files to use the new module.

**Tech Stack:** Next.js (revalidatePath), Vitest for testing

---

## Task 1: Create Cache Invalidation Module

**Files:**
- Create: `src/lib/cache/invalidate.ts`
- Create: `src/lib/cache/index.ts`

**Step 1: Create the invalidation module**

Create `src/lib/cache/invalidate.ts`:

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
    revalidatePath("/admin/members"); // Legacy path during transition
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

**Step 2: Create barrel export**

Create `src/lib/cache/index.ts`:

```typescript
export { invalidate } from "./invalidate";
```

**Step 3: Verify no TypeScript errors**

Run: `pnpm tsc --noEmit`
Expected: No errors

**Step 4: Commit**

```bash
git add src/lib/cache/
git commit -m "feat: add centralized cache invalidation module"
```

---

## Task 2: Add Tests for Multi-Path Functions

**Files:**
- Create: `src/lib/cache/invalidate.test.ts`

**Step 1: Write tests for multi-path invalidation functions**

Create `src/lib/cache/invalidate.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { revalidatePath } from "next/cache";
import { invalidate } from "./invalidate";

describe("invalidate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("single-path functions", () => {
    it("memberProfile invalidates /member/profile", () => {
      invalidate.memberProfile();
      expect(revalidatePath).toHaveBeenCalledWith("/member/profile");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberShelter invalidates /member/shelter", () => {
      invalidate.memberShelter();
      expect(revalidatePath).toHaveBeenCalledWith("/member/shelter");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminApplications invalidates /admin/applications", () => {
      invalidate.adminApplications();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/applications");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });
  });

  describe("multi-path functions", () => {
    it("adminProfiles invalidates both /admin/profiles and legacy /admin/members", () => {
      invalidate.adminProfiles();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/profiles");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/members");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("adminEmail invalidates both /admin/email and /admin/email/history", () => {
      invalidate.adminEmail();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/email");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/email/history");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });
  });
});
```

**Step 2: Run tests to verify they pass**

Run: `pnpm test src/lib/cache/invalidate.test.ts`
Expected: All tests pass

**Step 3: Commit**

```bash
git add src/lib/cache/invalidate.test.ts
git commit -m "test: add cache invalidation tests"
```

---

## Task 3: Migrate Member Actions

**Files:**
- Modify: `src/app/(portal)/member/profile/actions.ts`
- Modify: `src/app/(portal)/member/shelter/actions.ts`
- Modify: `src/app/(portal)/member/shifts/actions.ts`
- Modify: `src/app/(portal)/member/documents/actions.ts`

**Step 1: Migrate member/profile/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/member/profile");
```
With:
```typescript
invalidate.memberProfile();
```

**Step 2: Migrate member/shelter/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/member/shelter");
```
With:
```typescript
invalidate.memberShelter();
```

**Step 3: Migrate member/shifts/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/member/shifts");
```
With:
```typescript
invalidate.memberShifts();
```

**Step 4: Migrate member/documents/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/member/documents");
```
With:
```typescript
invalidate.memberDocuments();
```

**Step 5: Verify no TypeScript errors**

Run: `pnpm tsc --noEmit`
Expected: No errors

**Step 6: Run existing tests**

Run: `pnpm test`
Expected: All tests pass

**Step 7: Commit**

```bash
git add src/app/\(portal\)/member/
git commit -m "refactor: migrate member actions to centralized cache invalidation"
```

---

## Task 4: Migrate Admin Core Actions

**Files:**
- Modify: `src/app/(portal)/admin/members/actions.ts`
- Modify: `src/app/(portal)/admin/applications/actions.ts`
- Modify: `src/app/(portal)/admin/shelters/actions.ts`
- Modify: `src/app/(portal)/admin/shifts/actions.ts`

**Step 1: Migrate admin/members/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/admin/profiles");
revalidatePath("/admin/members"); // Keep old path for transition
```
With:
```typescript
invalidate.adminProfiles();
```

**Step 2: Migrate admin/applications/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/admin/applications");
```
With:
```typescript
invalidate.adminApplications();
```

**Step 3: Migrate admin/shelters/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/admin/shelters");
```
With:
```typescript
invalidate.adminShelters();
```

**Step 4: Migrate admin/shifts/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/admin/shifts");
```
With:
```typescript
invalidate.adminShifts();
```

**Step 5: Verify no TypeScript errors**

Run: `pnpm tsc --noEmit`
Expected: No errors

**Step 6: Run existing tests**

Run: `pnpm test`
Expected: All tests pass

**Step 7: Commit**

```bash
git add src/app/\(portal\)/admin/members/ src/app/\(portal\)/admin/applications/ src/app/\(portal\)/admin/shelters/ src/app/\(portal\)/admin/shifts/
git commit -m "refactor: migrate admin core actions to centralized cache invalidation"
```

---

## Task 5: Migrate Admin Secondary Actions

**Files:**
- Modify: `src/app/(portal)/admin/pods/actions.ts`
- Modify: `src/app/(portal)/admin/documents/actions.ts`
- Modify: `src/app/(portal)/admin/payments/actions.ts`
- Modify: `src/app/(portal)/admin/email/actions.ts`

**Step 1: Migrate admin/pods/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/admin/pods");
```
With:
```typescript
invalidate.adminPods();
```

**Step 2: Migrate admin/documents/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/admin/documents");
```
With:
```typescript
invalidate.adminDocuments();
```

**Step 3: Migrate admin/payments/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace:
```typescript
revalidatePath("/admin/payments");
revalidatePath("/admin/profiles");
revalidatePath("/admin/members"); // Keep old path for transition
```
With:
```typescript
invalidate.adminPayments();
invalidate.adminProfiles();
```

Also replace standalone:
```typescript
revalidatePath("/admin/payments");
```
With:
```typescript
invalidate.adminPayments();
```

**Step 4: Migrate admin/email/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace:
```typescript
revalidatePath("/admin/email");
revalidatePath("/admin/email/history");
```
With:
```typescript
invalidate.adminEmail();
```

**Step 5: Verify no TypeScript errors**

Run: `pnpm tsc --noEmit`
Expected: No errors

**Step 6: Run existing tests**

Run: `pnpm test`
Expected: All tests pass

**Step 7: Commit**

```bash
git add src/app/\(portal\)/admin/pods/ src/app/\(portal\)/admin/documents/ src/app/\(portal\)/admin/payments/ src/app/\(portal\)/admin/email/
git commit -m "refactor: migrate admin secondary actions to centralized cache invalidation"
```

---

## Task 6: Migrate Settings Actions

**Files:**
- Modify: `src/app/(portal)/admin/settings/fees/actions.ts`
- Modify: `src/app/(portal)/admin/settings/pricing/actions.ts`
- Modify: `src/app/(portal)/admin/settings/discounts/actions.ts`
- Modify: `src/app/(portal)/admin/settings/dates/actions.ts`

**Step 1: Migrate settings/fees/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/admin/settings/fees");
```
With:
```typescript
invalidate.settingsFees();
```

**Step 2: Migrate settings/pricing/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/admin/settings/pricing");
```
With:
```typescript
invalidate.settingsPricing();
```

**Step 3: Migrate settings/discounts/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/admin/settings/discounts");
```
With:
```typescript
invalidate.settingsDiscounts();
```

**Step 4: Migrate settings/dates/actions.ts**

Replace:
```typescript
import { revalidatePath } from "next/cache";
```
With:
```typescript
import { invalidate } from "@/lib/cache";
```

Replace all occurrences of:
```typescript
revalidatePath("/admin/settings/dates");
```
With:
```typescript
invalidate.settingsDates();
```

**Step 5: Verify no TypeScript errors**

Run: `pnpm tsc --noEmit`
Expected: No errors

**Step 6: Run all tests**

Run: `pnpm test`
Expected: All tests pass

**Step 7: Commit**

```bash
git add src/app/\(portal\)/admin/settings/
git commit -m "refactor: migrate settings actions to centralized cache invalidation"
```

---

## Task 7: Update CLAUDE.md

**Files:**
- Modify: `CLAUDE.md`

**Step 1: Add cache invalidation section**

Add after the "Server Actions" section:

```markdown
## Cache Invalidation
- Use `invalidate.*` from `@/lib/cache` instead of direct `revalidatePath()` calls
- Multi-path invalidations are encapsulated (e.g., `invalidate.adminProfiles()` handles legacy paths)
- Available functions: `memberProfile`, `memberShelter`, `memberShifts`, `memberDocuments`, `adminProfiles`, `adminApplications`, `adminShelters`, `adminShifts`, `adminPods`, `adminDocuments`, `adminPayments`, `adminEmail`, `settingsFees`, `settingsPricing`, `settingsDiscounts`, `settingsDates`
```

**Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: add cache invalidation patterns to CLAUDE.md"
```

---

## Task 8: Final Verification

**Step 1: Run full test suite**

Run: `pnpm test`
Expected: All tests pass (should be 130+ tests)

**Step 2: Run TypeScript check**

Run: `pnpm tsc --noEmit`
Expected: No errors

**Step 3: Verify no remaining direct revalidatePath calls in actions**

Run: `grep -r "from \"next/cache\"" src/app/`
Expected: No results (all revalidatePath imports removed from actions)

**Step 4: Build check**

Run: `pnpm build`
Expected: Build succeeds
