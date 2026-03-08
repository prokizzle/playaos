# Plan Limit Enforcement — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Enforce plan limits (members, admins, orgs, broadcasts, custom domains) with inline errors and role-aware upgrade messaging.

**Architecture:** A `checkPlanLimit` helper reads the org's plan, looks up limits from `PLANS` config, counts current usage via Drizzle, and throws a new `PlanLimitError` if exceeded. Five existing server actions call this helper. A `<PlanLimitAlert>` component renders the error inline with a billing link for super admins.

**Tech Stack:** TypeScript, Drizzle ORM, Vitest, React (Server Components + Client Components), existing error hierarchy in `src/lib/errors/`.

---

## Conventions

- **Auth:** Use `requireOrgContext()` from `@/lib/auth/clerk` — returns `{ orgId, profileId, userId, clerkUserId, role }`.
- **Errors:** Extend `ActionError` in `src/lib/errors/errors.ts`. Error codes are defined in `src/lib/errors/result.ts`.
- **Error handling:** Server actions use `withErrorHandling()` which catches errors and returns `Result<T>`.
- **Testing:** Vitest with `vi.mock`, `vi.fn`. Tests live next to source files. Use `vi.hoisted()` for mock variables referenced in `vi.mock()` factories.
- **Auth mock:** `vi.mock("@/lib/auth/clerk", () => ({ requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "user-1", userId: "user-1", clerkUserId: "clerk-1", clerkOrgId: "clerk-org-1", role: "admin", email: "test@example.com" }) }))`
- **DB mock:** Mock `@/lib/drizzle` with `db` object exposing `query.*`, `select`, `insert`, `update`, `delete`.
- **Lint:** `npx biome check --write` to auto-fix. 2 spaces, double quotes, semicolons, 120 col.
- **Commit style:** Conventional Commits: `feat:`, `test:`, `fix:`.

---

### Task 1: Add `PLAN_LIMIT` error code and `PlanLimitError` class

**Files:**
- Modify: `src/lib/errors/result.ts` (add `"PLAN_LIMIT"` to `ErrorCode` union)
- Modify: `src/lib/errors/errors.ts` (add `PlanLimitError` class)
- Test: `src/lib/errors/errors.test.ts` (new file)

**Step 1: Write the failing test**

Create `src/lib/errors/errors.test.ts`:

```typescript
import { describe, expect, it } from "vitest";

import { PlanLimitError } from "./errors";

describe("PlanLimitError", () => {
  it("creates error with plan limit details", () => {
    const error = new PlanLimitError({
      limitName: "members",
      currentCount: 25,
      maxAllowed: 25,
      planName: "Free",
    });

    expect(error.message).toBe("Your Free plan allows 25 members. Upgrade your plan to add more.");
    expect(error.code).toBe("PLAN_LIMIT");
    expect(error.limitName).toBe("members");
    expect(error.currentCount).toBe(25);
    expect(error.maxAllowed).toBe(25);
    expect(error.planName).toBe("Free");
  });

  it("uses correct noun for each limit name", () => {
    const admins = new PlanLimitError({ limitName: "admins", currentCount: 1, maxAllowed: 1, planName: "Free" });
    expect(admins.message).toContain("1 admin users");

    const camps = new PlanLimitError({ limitName: "camps", currentCount: 1, maxAllowed: 1, planName: "Free" });
    expect(camps.message).toContain("1 organizations");

    const broadcasts = new PlanLimitError({ limitName: "broadcasts", currentCount: 100, maxAllowed: 100, planName: "Free" });
    expect(broadcasts.message).toContain("100 monthly broadcasts");

    const domain = new PlanLimitError({ limitName: "customDomain", currentCount: 0, maxAllowed: 0, planName: "Free" });
    expect(domain.message).toContain("custom domains");
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/errors/errors.test.ts`
Expected: FAIL — `PlanLimitError` not found

**Step 3: Add `PLAN_LIMIT` to `ErrorCode`**

In `src/lib/errors/result.ts`, add `"PLAN_LIMIT"` to the `ErrorCode` union type:

```typescript
export type ErrorCode =
  | "AUTH_REQUIRED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "PLAN_LIMIT"
  | "DATABASE"
  | "UNKNOWN";
```

**Step 4: Add `PlanLimitError` class**

In `src/lib/errors/errors.ts`, add after `ValidationError`:

```typescript
/** Plan limit noun mapping */
const PLAN_LIMIT_NOUNS: Record<string, string> = {
  members: "members",
  admins: "admin users",
  camps: "organizations",
  broadcasts: "monthly broadcasts",
  customDomain: "custom domains",
};

/** Organization has exceeded plan tier limits */
export class PlanLimitError extends ActionError {
  limitName: string;
  currentCount: number;
  maxAllowed: number;
  planName: string;

  constructor(details: { limitName: string; currentCount: number; maxAllowed: number; planName: string }) {
    const noun = PLAN_LIMIT_NOUNS[details.limitName] ?? details.limitName;
    super(
      `Your ${details.planName} plan allows ${details.maxAllowed} ${noun}. Upgrade your plan to add more.`,
      "PLAN_LIMIT",
      details,
    );
    this.limitName = details.limitName;
    this.currentCount = details.currentCount;
    this.maxAllowed = details.maxAllowed;
    this.planName = details.planName;
  }
}
```

**Step 5: Update `categorizeError` in handler**

In `src/lib/errors/handler.ts`, the existing `categorizeError` already checks `instanceof ActionError` and returns `error.code`, so `PlanLimitError` (which extends `ActionError`) is handled automatically. No change needed.

**Step 6: Run test to verify it passes**

Run: `pnpm test -- src/lib/errors/errors.test.ts`
Expected: PASS

**Step 7: Commit**

```bash
git add src/lib/errors/result.ts src/lib/errors/errors.ts src/lib/errors/errors.test.ts
git commit -m "feat: add PlanLimitError class and PLAN_LIMIT error code"
```

---

### Task 2: Create `checkPlanLimit` helper

**Files:**
- Create: `src/lib/gates/plan-limits.ts`
- Test: `src/lib/gates/plan-limits.test.ts` (new file)

**Context:** The `PLANS` config lives in `src/config/plans.ts` and has this shape:

```typescript
export const PLANS: Record<string, PlanDefinition> = {
  free: { id: "free", name: "Free", maxMembers: 25, maxAdmins: 1, maxCamps: 1, maxBroadcasts: 100, customDomain: false, ... },
  pro:  { id: "pro",  name: "Pro",  maxMembers: 150, maxAdmins: 5, maxCamps: 3, maxBroadcasts: 1000, customDomain: true, ... },
  scale: { ... },
};
```

The `organizations` table has `plan` (text, defaults "free") and `ownerClerkUserId` (text).

**Step 1: Write the failing tests**

Create `src/lib/gates/plan-limits.test.ts`:

```typescript
import { describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn());
const mockSelect = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      organizations: { findFirst: mockFindFirst },
    },
    select: mockSelect,
  },
}));

// Mock the count result chain
const mockCountChain = () => {
  const chain = {
    from: vi.fn().mockReturnValue(chain),
    where: vi.fn().mockResolvedValue([{ count: 10 }]),
  };
  mockSelect.mockReturnValue(chain);
  return chain;
};

import { checkPlanLimit } from "./plan-limits";

describe("checkPlanLimit", () => {
  it("passes when under member limit", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 20 }]);

    await expect(checkPlanLimit("org-1", "members")).resolves.toBeUndefined();
  });

  it("throws PlanLimitError when at member limit", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 25 }]);

    await expect(checkPlanLimit("org-1", "members")).rejects.toThrow("Your Free plan allows 25 members");
  });

  it("throws PlanLimitError when over member limit", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 30 }]);

    await expect(checkPlanLimit("org-1", "members")).rejects.toThrow("Your Free plan allows 25 members");
  });

  it("passes for pro plan with higher limits", async () => {
    mockFindFirst.mockResolvedValue({ plan: "pro" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 100 }]);

    await expect(checkPlanLimit("org-1", "members")).resolves.toBeUndefined();
  });

  it("defaults to free plan when org has no plan set", async () => {
    mockFindFirst.mockResolvedValue({ plan: null });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 25 }]);

    await expect(checkPlanLimit("org-1", "members")).rejects.toThrow("Your Free plan allows 25 members");
  });

  it("throws for customDomain boolean gate on free plan", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });

    await expect(checkPlanLimit("org-1", "customDomain")).rejects.toThrow("custom domains");
  });

  it("passes for customDomain on pro plan", async () => {
    mockFindFirst.mockResolvedValue({ plan: "pro" });

    await expect(checkPlanLimit("org-1", "customDomain")).resolves.toBeUndefined();
  });

  it("checks admin count for admins limit", async () => {
    mockFindFirst.mockResolvedValue({ plan: "free" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 1 }]);

    await expect(checkPlanLimit("org-1", "admins")).rejects.toThrow("Your Free plan allows 1 admin users");
  });

  it("passes for scale plan with Infinity limits", async () => {
    mockFindFirst.mockResolvedValue({ plan: "scale" });
    const chain = mockCountChain();
    chain.where.mockResolvedValue([{ count: 9999 }]);

    await expect(checkPlanLimit("org-1", "members")).resolves.toBeUndefined();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/gates/plan-limits.test.ts`
Expected: FAIL — module not found

**Step 3: Implement `checkPlanLimit`**

Create `src/lib/gates/plan-limits.ts`:

```typescript
import { and, count, eq, gte, inArray, sql } from "drizzle-orm";

import { PLANS } from "@/config/plans";
import { db } from "@/lib/drizzle";
import { notificationLog, organizations, profiles } from "@/lib/drizzle/schema/schema";
import { PlanLimitError } from "@/lib/errors/errors";

type LimitName = "members" | "admins" | "camps" | "broadcasts" | "customDomain";

/**
 * Check whether an org has exceeded a plan limit. Throws PlanLimitError if exceeded.
 *
 * For "camps", pass the ownerClerkUserId instead of orgId.
 */
export async function checkPlanLimit(orgId: string, limitName: LimitName): Promise<void> {
  // Fetch org's plan
  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { plan: true, ownerClerkUserId: true },
  });

  const planId = org?.plan ?? "free";
  const plan = PLANS[planId] ?? PLANS.free;

  // Boolean gate for customDomain
  if (limitName === "customDomain") {
    if (!plan.customDomain) {
      throw new PlanLimitError({ limitName, currentCount: 0, maxAllowed: 0, planName: plan.name });
    }
    return;
  }

  // Infinity means unlimited
  const max = getLimitValue(plan, limitName);
  if (max === Infinity) return;

  const currentCount = await countUsage(orgId, limitName, org?.ownerClerkUserId ?? "");
  if (currentCount >= max) {
    throw new PlanLimitError({ limitName, currentCount, maxAllowed: max, planName: plan.name });
  }
}

function getLimitValue(plan: (typeof PLANS)[string], limitName: LimitName): number {
  switch (limitName) {
    case "members":
      return plan.maxMembers;
    case "admins":
      return plan.maxAdmins;
    case "camps":
      return plan.maxCamps;
    case "broadcasts":
      return plan.maxBroadcasts;
    default:
      return 0;
  }
}

async function countUsage(orgId: string, limitName: LimitName, ownerClerkUserId: string): Promise<number> {
  switch (limitName) {
    case "members": {
      const [row] = await db
        .select({ count: count() })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active")));
      return row?.count ?? 0;
    }
    case "admins": {
      const [row] = await db
        .select({ count: count() })
        .from(profiles)
        .where(and(eq(profiles.orgId, orgId), inArray(profiles.role, ["admin", "super_admin"])));
      return row?.count ?? 0;
    }
    case "camps": {
      const [row] = await db
        .select({ count: count() })
        .from(organizations)
        .where(eq(organizations.ownerClerkUserId, ownerClerkUserId));
      return row?.count ?? 0;
    }
    case "broadcasts": {
      const startOfMonth = new Date();
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);
      const [row] = await db
        .select({ count: count() })
        .from(notificationLog)
        .where(
          and(
            eq(notificationLog.orgId, orgId),
            eq(notificationLog.category, "admin_broadcast"),
            eq(notificationLog.status, "sent"),
            gte(notificationLog.createdAt, startOfMonth.toISOString()),
          ),
        );
      return row?.count ?? 0;
    }
    default:
      return 0;
  }
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/lib/gates/plan-limits.test.ts`
Expected: PASS

**Step 5: Lint**

Run: `npx biome check --write src/lib/gates/plan-limits.ts src/lib/gates/plan-limits.test.ts`

**Step 6: Commit**

```bash
git add src/lib/gates/plan-limits.ts src/lib/gates/plan-limits.test.ts
git commit -m "feat: add checkPlanLimit helper for plan enforcement"
```

---

### Task 3: Create `<PlanLimitAlert>` component

**Files:**
- Create: `src/components/plan-limit-alert.tsx`
- Test: `src/components/plan-limit-alert.test.tsx`

**Context:** This is a client component that receives plan limit error details and the user's role. Super admins get an upgrade link to `/billing` (opens in new tab). Regular admins get a "contact your owner" message.

**Step 1: Write the failing test**

Create `src/components/plan-limit-alert.test.tsx`:

```typescript
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlanLimitAlert } from "./plan-limit-alert";

describe("PlanLimitAlert", () => {
  const baseProps = {
    limitName: "members" as const,
    currentCount: 25,
    maxAllowed: 25,
    planName: "Free",
  };

  it("shows upgrade link for super_admin", () => {
    render(<PlanLimitAlert {...baseProps} role="super_admin" />);

    expect(screen.getByText(/Free plan allows 25 members/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /upgrade your plan/i });
    expect(link).toHaveAttribute("href", "/billing");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("shows contact owner message for admin", () => {
    render(<PlanLimitAlert {...baseProps} role="admin" />);

    expect(screen.getByText(/Free plan allows 25 members/)).toBeInTheDocument();
    expect(screen.getByText(/ask your organization owner/i)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows contact owner message for member", () => {
    render(<PlanLimitAlert {...baseProps} role="member" />);

    expect(screen.getByText(/ask your organization owner/i)).toBeInTheDocument();
  });

  it("maps limitName to correct display noun", () => {
    render(<PlanLimitAlert limitName="admins" currentCount={1} maxAllowed={1} planName="Free" role="admin" />);
    expect(screen.getByText(/1 admin users/)).toBeInTheDocument();

    render(<PlanLimitAlert limitName="broadcasts" currentCount={100} maxAllowed={100} planName="Free" role="admin" />);
    expect(screen.getByText(/100 monthly broadcasts/)).toBeInTheDocument();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/components/plan-limit-alert.test.tsx`
Expected: FAIL — module not found

**Step 3: Implement the component**

Create `src/components/plan-limit-alert.tsx`:

```tsx
"use client";

const LIMIT_NOUNS: Record<string, string> = {
  members: "members",
  admins: "admin users",
  camps: "organizations",
  broadcasts: "monthly broadcasts",
  customDomain: "custom domains",
};

interface PlanLimitAlertProps {
  limitName: string;
  currentCount: number;
  maxAllowed: number;
  planName: string;
  role: string;
}

export function PlanLimitAlert({ limitName, maxAllowed, planName, role }: PlanLimitAlertProps) {
  const noun = LIMIT_NOUNS[limitName] ?? limitName;
  const isSuperAdmin = role === "super_admin";

  return (
    <div className="alert alert-warning" role="alert">
      <div>
        <p>
          Your {planName} plan allows {maxAllowed} {noun}.{" "}
          {isSuperAdmin ? (
            <a href="/billing" target="_blank" rel="noopener noreferrer" className="link font-semibold">
              Upgrade your plan
            </a>
          ) : (
            <span>Ask your organization owner to upgrade.</span>
          )}
        </p>
      </div>
    </div>
  );
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/components/plan-limit-alert.test.tsx`
Expected: PASS

**Step 5: Lint**

Run: `npx biome check --write src/components/plan-limit-alert.tsx src/components/plan-limit-alert.test.tsx`

**Step 6: Commit**

```bash
git add src/components/plan-limit-alert.tsx src/components/plan-limit-alert.test.tsx
git commit -m "feat: add PlanLimitAlert component with role-aware upgrade messaging"
```

---

### Task 4: Enforce member limit on application approval

**Files:**
- Modify: `src/app/(portal)/admin/applications/actions.ts:302-352` (add `checkPlanLimit` call)
- Test: Add one test case to existing test file (or create if none exists)

**Context:** The `approveApplication` function already has a `CAMP_CAPACITY` check (env var). Add `checkPlanLimit` before it. The function runs inside a transaction and uses `requireOrgContext()`.

**Step 1: Write the failing test**

Find the existing test file first. If `src/app/(portal)/admin/applications/actions.test.ts` doesn't exist, create it. Add this test case:

```typescript
it("rejects when org exceeds plan member limit", async () => {
  // Import the mocked checkPlanLimit
  const { PlanLimitError } = await import("@/lib/errors/errors");

  // Mock checkPlanLimit to throw
  const { checkPlanLimit } = await import("@/lib/gates/plan-limits");
  vi.mocked(checkPlanLimit).mockRejectedValueOnce(
    new PlanLimitError({ limitName: "members", currentCount: 25, maxAllowed: 25, planName: "Free" }),
  );

  const result = await approveApplication("app-1");
  expect(result.success).toBe(false);
  expect(result.error).toContain("Free plan allows 25 members");
});
```

Note: You'll need to add `vi.mock("@/lib/gates/plan-limits", () => ({ checkPlanLimit: vi.fn() }))` to the test file's mocks.

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/app/(portal)/admin/applications/actions.test.ts`
Expected: FAIL — checkPlanLimit not called in implementation

**Step 3: Add enforcement to `approveApplication`**

In `src/app/(portal)/admin/applications/actions.ts`:

1. Add import at top:
```typescript
import { checkPlanLimit } from "@/lib/gates/plan-limits";
```

2. Add the check right after `requireOrgContext()` and before the transaction (line ~304):
```typescript
export async function approveApplication(applicationId: string) {
  const { orgId, userId: actorUserId } = await requireOrgContext();

  // Check plan member limit before proceeding
  await checkPlanLimit(orgId, "members");

  const currentYear = new Date().getFullYear();
  // ... rest of function unchanged
```

Note: The check is outside the transaction because `checkPlanLimit` uses its own queries. The existing `CAMP_CAPACITY` check inside the transaction provides a secondary lock-based check. Both can coexist.

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/app/(portal)/admin/applications/actions.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/app/(portal)/admin/applications/actions.ts src/app/(portal)/admin/applications/actions.test.ts
git commit -m "feat: enforce plan member limit on application approval"
```

---

### Task 5: Enforce admin limit on role assignment

**Files:**
- Modify: `src/app/(portal)/admin/members/actions.ts:86-102` (add `checkPlanLimit` call)
- Test: `src/app/(portal)/admin/members/actions.test.ts` (add test case)

**Context:** `updateProfileRole(profileId, role)` updates a profile's role. Only check when assigning `admin` or `super_admin`, not on demotion.

**Step 1: Write the failing test**

```typescript
it("rejects admin role assignment when plan limit reached", async () => {
  const { PlanLimitError } = await import("@/lib/errors/errors");
  const { checkPlanLimit } = await import("@/lib/gates/plan-limits");
  vi.mocked(checkPlanLimit).mockRejectedValueOnce(
    new PlanLimitError({ limitName: "admins", currentCount: 1, maxAllowed: 1, planName: "Free" }),
  );

  const result = await updateProfileRole("profile-1", "admin");
  expect(result).toHaveProperty("error");
});

it("skips plan check when demoting to member", async () => {
  const { checkPlanLimit } = await import("@/lib/gates/plan-limits");

  const result = await updateProfileRole("profile-1", "member");
  expect(checkPlanLimit).not.toHaveBeenCalled();
  expect(result).toEqual({ success: true });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/app/(portal)/admin/members/actions.test.ts`
Expected: FAIL

**Step 3: Add enforcement to `updateProfileRole`**

In `src/app/(portal)/admin/members/actions.ts`:

1. Add import:
```typescript
import { checkPlanLimit } from "@/lib/gates/plan-limits";
```

2. Add check before the DB update:
```typescript
export async function updateProfileRole(profileId: string, role: string) {
  const { orgId, userId } = await requireOrgContext();

  try {
    // Only check admin limit when elevating to admin/super_admin
    if (role === "admin" || role === "super_admin") {
      await checkPlanLimit(orgId, "admins");
    }

    await db
      .update(profiles)
      .set({ role })
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
    // ... rest unchanged
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/app/(portal)/admin/members/actions.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/app/(portal)/admin/members/actions.ts src/app/(portal)/admin/members/actions.test.ts
git commit -m "feat: enforce plan admin limit on role assignment"
```

---

### Task 6: Enforce org creation limit

**Files:**
- Modify: `src/app/(platform)/orgs/new/actions.ts:42-141` (add limit check)
- Modify: `src/app/(platform)/orgs/new/actions.test.ts` (add test case)

**Context:** `createOrg` uses `auth()` from Clerk (not `requireOrgContext()` — this is a platform-level action, not org-scoped). The org doesn't exist yet, so we need to check the user's existing org count.

Since there's no org yet, we can't call `checkPlanLimit(orgId, "camps")`. Instead, count the user's existing orgs directly and check against the free plan limit (all new orgs start on free).

**Step 1: Write the failing test**

In `src/app/(platform)/orgs/new/actions.test.ts`, add:

```typescript
it("rejects when user already owns max orgs for plan", async () => {
  // Mock findFirst for slug check (not taken)
  mockFindFirst.mockResolvedValueOnce(null);

  // Mock the org count query to return max reached
  // The implementation will count orgs owned by the user
  mockOrgCount.mockResolvedValueOnce([{ count: 1 }]);

  const fd = new FormData();
  fd.set("name", "Another Camp");
  fd.set("slug", "another");
  fd.set("preset", "theme_camp");

  const result = await createOrg(fd);
  expect(result.success).toBe(false);
});
```

Note: You'll need to add a `mockOrgCount` hoisted mock. The exact mock structure depends on how you implement the count query — see step 3.

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/app/(platform)/orgs/new/actions.test.ts`
Expected: FAIL

**Step 3: Add enforcement to `createOrg`**

In `src/app/(platform)/orgs/new/actions.ts`, after the slug availability check (line ~76), add:

```typescript
import { count } from "drizzle-orm";
import { PLANS } from "@/config/plans";

// ... inside createOrg, after slug check:

// Check if user has reached org creation limit (new orgs always start on free plan)
const [orgCountRow] = await db
  .select({ count: count() })
  .from(organizations)
  .where(eq(organizations.ownerClerkUserId, userId));
const existingOrgCount = orgCountRow?.count ?? 0;
const freePlan = PLANS.free;
if (existingOrgCount >= freePlan.maxCamps) {
  return {
    success: false,
    error: `Your account can create up to ${freePlan.maxCamps} organization${freePlan.maxCamps === 1 ? "" : "s"} on the Free plan. Upgrade an existing organization to create more.`,
  };
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/app/(platform)/orgs/new/actions.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/app/(platform)/orgs/new/actions.ts src/app/(platform)/orgs/new/actions.test.ts
git commit -m "feat: enforce org creation limit based on free plan"
```

---

### Task 7: Enforce broadcast limit

**Files:**
- Modify: `src/app/(portal)/admin/notifications/actions.ts:18-89` (add `checkPlanLimit` call)
- Test: `src/app/(portal)/admin/notifications/actions.test.ts` (new or existing)

**Context:** `sendPushNotification` already uses `withErrorHandling` and `requireOrgContext()`.

**Step 1: Write the failing test**

```typescript
it("rejects when monthly broadcast limit reached", async () => {
  const { PlanLimitError } = await import("@/lib/errors/errors");
  const { checkPlanLimit } = await import("@/lib/gates/plan-limits");
  vi.mocked(checkPlanLimit).mockRejectedValueOnce(
    new PlanLimitError({ limitName: "broadcasts", currentCount: 100, maxAllowed: 100, planName: "Free" }),
  );

  const result = await sendPushNotification({ segments: ["All"], title: "Test", body: "Test" });
  expect(result.success).toBe(false);
  expect(result.error).toContain("Free plan allows 100 monthly broadcasts");
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/app/(portal)/admin/notifications/actions.test.ts`
Expected: FAIL

**Step 3: Add enforcement to `sendPushNotification`**

In `src/app/(portal)/admin/notifications/actions.ts`:

1. Add import:
```typescript
import { checkPlanLimit } from "@/lib/gates/plan-limits";
```

2. Add check inside the `withErrorHandling` callback, after the admin role check and before the input validation:
```typescript
// Check broadcast limit
await checkPlanLimit(orgId, "broadcasts");

// Validate input
if (!input.title || input.title.length > 100) {
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/app/(portal)/admin/notifications/actions.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/app/(portal)/admin/notifications/actions.ts src/app/(portal)/admin/notifications/actions.test.ts
git commit -m "feat: enforce plan broadcast limit on push notifications"
```

---

### Task 8: Enforce custom domain limit

**Files:**
- Modify: `src/app/(platform)/orgs/[orgId]/settings/actions.ts:15-38` (add `checkPlanLimit` call)
- Test: `src/app/(platform)/orgs/[orgId]/settings/actions.test.ts` (new or existing)

**Context:** `saveCustomDomain` currently has no auth check (just Zod validation). It needs both an auth check and a plan check.

**Step 1: Write the failing test**

```typescript
it("rejects custom domain on free plan", async () => {
  const { PlanLimitError } = await import("@/lib/errors/errors");
  const { checkPlanLimit } = await import("@/lib/gates/plan-limits");
  vi.mocked(checkPlanLimit).mockRejectedValueOnce(
    new PlanLimitError({ limitName: "customDomain", currentCount: 0, maxAllowed: 0, planName: "Free" }),
  );

  const fd = new FormData();
  fd.set("orgId", "550e8400-e29b-41d4-a716-446655440000");
  fd.set("customDomain", "mycamp.com");

  const result = await saveCustomDomain(fd);
  expect(result.success).toBe(false);
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/app/(platform)/orgs/\\[orgId\\]/settings/actions.test.ts`
Expected: FAIL

**Step 3: Add enforcement to `saveCustomDomain`**

In `src/app/(platform)/orgs/[orgId]/settings/actions.ts`:

1. Add import:
```typescript
import { checkPlanLimit } from "@/lib/gates/plan-limits";
```

2. Add check after Zod validation, before DB update:
```typescript
const { orgId, customDomain } = parsed.data;

// Check if plan allows custom domains
try {
  await checkPlanLimit(orgId, "customDomain");
} catch (error) {
  if (error instanceof Error) {
    return { success: false, error: error.message };
  }
  return { success: false, error: "Plan limit exceeded" };
}

// Save to DB first
await db.update(organizations).set({ customDomain }).where(eq(organizations.id, orgId));
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/app/(platform)/orgs/\\[orgId\\]/settings/actions.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add "src/app/(platform)/orgs/[orgId]/settings/actions.ts" "src/app/(platform)/orgs/[orgId]/settings/actions.test.ts"
git commit -m "feat: enforce plan custom domain gate"
```

---

### Task 9: Final lint, typecheck, and build verification

**Step 1: Run lint**

Run: `npx biome check --write`
Fix any issues.

**Step 2: Run typecheck**

Run: `pnpm tsc --noEmit`
Fix any type errors.

**Step 3: Run tests**

Run: `pnpm test`
All tests should pass.

**Step 4: Run build**

Run: `pnpm run build`
Build should succeed.

**Step 5: Commit any fixes**

```bash
git add -A
git commit -m "chore: lint and type fixes for plan enforcement"
```
