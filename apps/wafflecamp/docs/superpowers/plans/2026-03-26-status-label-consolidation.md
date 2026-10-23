# Status Label Consolidation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Consolidate `approved`/`active` profile statuses and add human-readable badge labels across the admin portal.

**Architecture:** DB migration to merge `approved` → `active`, update contracts and state machines, add a shared `statusLabels` mapping in `member-badges.ts`, then update all badge rendering sites to use labels instead of raw DB values.

**Tech Stack:** Supabase (Postgres migration), TypeScript contracts (state machines), Next.js (React components), DaisyUI (badge classes)

---

### Task 1: Database Migration — Consolidate `approved` → `active`

**Files:**
- Create: `supabase/migrations/00212_consolidate_approved_active_status.sql`

- [ ] **Step 1: Write the migration**

Create `supabase/migrations/00212_consolidate_approved_active_status.sql`:

```sql
-- Consolidate approved → active profile status
-- These two statuses are functionally identical, created by different code paths.
-- After this migration, only 'active' is used for current members.

-- 1. Migrate data
UPDATE profiles SET status = 'active' WHERE status = 'approved';

-- 2. Tighten constraint (remove 'approved')
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_status_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_status_check
  CHECK (status IN (
    'registered', 'pending', 'invite_sent', 'interview_scheduled',
    'interviewed', 'active', 'waitlisted', 'rejected', 'inactive'
  ));

-- 3. Update member_dues_status view WHERE clause
-- The view from migration 00211 has: WHERE p.status IN ('approved', 'active') OR p.role = 'admin'
-- Simplify to just 'active' since 'approved' no longer exists
DROP VIEW IF EXISTS member_dues_status;
CREATE VIEW member_dues_status AS
SELECT
  p.id AS user_id, p.name, p.email,
  p.status AS member_status,
  EXTRACT(year FROM now())::integer AS year,
  cy.attendance_response,
  COALESCE(public.has_user_logged_in(p.id), false) AS has_logged_in,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_base_dues,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
  ) AS has_paid_rv_dues,
  (
    SELECT dp.dues_type::text
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    LIMIT 1
  ) AS rv_type,
  COALESCE((
    SELECT sum(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues', 'rv_30amp', 'rv_50amp')
  ), 0) AS total_paid,
  COALESCE((
    SELECT sum(dp.total)
    FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
    AND pay.payment_status = 'succeeded'
    AND dp.year = EXTRACT(year FROM now())::integer
    AND dp.dues_type = 'donation'
  ), 0) AS total_donations,
  EXISTS (
    SELECT 1 FROM shelters s
    WHERE s.owner_user_id = p.id
    AND s.shelter_type IN ('rv', 'trailer')
    AND s.year = EXTRACT(year FROM now())::integer
  ) AS owns_rv_shelter,
  (
    SELECT s.rv_amperage
    FROM shelters s
    WHERE s.owner_user_id = p.id
    AND s.shelter_type IN ('rv', 'trailer')
    AND s.year = EXTRACT(year FROM now())::integer
    LIMIT 1
  ) AS rv_amperage
FROM profiles p
LEFT JOIN member_camp_years cy
  ON cy.user_id = p.id AND cy.year = EXTRACT(year FROM now())::integer
WHERE p.status IN ('active') OR p.role = 'admin'
ORDER BY p.name;
```

- [ ] **Step 2: Commit**

```bash
git add supabase/migrations/00212_consolidate_approved_active_status.sql
git commit -m "feat: consolidate approved → active profile status and update view"
```

---

### Task 2: Contracts — Remove `approved` from profile state machine

**Files:**
- Modify: `src/lib/contracts/profile-status.ts`
- Modify: `src/lib/contracts/profile-status.test.ts`
- Modify: `src/lib/contracts/application-profile-sync.ts`
- Modify: `src/lib/contracts/application-profile-sync.test.ts`

- [ ] **Step 1: Update profile-status.ts**

Replace the entire content of `src/lib/contracts/profile-status.ts`:

```typescript
/**
 * Profile Status State Machine
 *
 * Defines valid status transitions for member profiles.
 * Enforces the membership lifecycle at runtime.
 *
 * Flow:
 *   registered → pending | invite_sent | active | waitlisted | rejected  (submit or admin action)
 *   pending → invite_sent | active | waitlisted | rejected  (admin action)
 *   invite_sent → interview_scheduled | interviewed | active | waitlisted | rejected
 *   interview_scheduled → invite_sent | interviewed | active | waitlisted | rejected
 *   interviewed → active | waitlisted | rejected
 *   waitlisted → active | rejected        (off waitlist)
 *   active → inactive                     (admin deactivates)
 *   inactive → active                     (admin reactivates)
 *   rejected → []                         (terminal)
 */

import { ContractError, requires } from "./index";

/** All valid profile statuses */
export const PROFILE_STATUSES = [
  "registered",
  "pending",
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "waitlisted",
  "active",
  "rejected",
  "inactive",
] as const;

export type ProfileStatus = (typeof PROFILE_STATUSES)[number];

/** Terminal statuses - no further transitions allowed */
export const TERMINAL_PROFILE_STATUSES: ProfileStatus[] = ["rejected"];

/**
 * Valid status transitions.
 * Key = current status, Value = array of allowed next statuses.
 */
export const PROFILE_TRANSITIONS: Record<ProfileStatus, ProfileStatus[]> = {
  registered: ["pending", "invite_sent", "active", "waitlisted", "rejected"],
  pending: ["invite_sent", "active", "waitlisted", "rejected"],
  invite_sent: ["interview_scheduled", "interviewed", "active", "waitlisted", "rejected"],
  interview_scheduled: ["invite_sent", "interviewed", "active", "waitlisted", "rejected"],
  interviewed: ["active", "waitlisted", "rejected"],
  waitlisted: ["active", "rejected"],
  active: ["inactive"],
  rejected: [],
  inactive: ["active"],
};

/**
 * Check if a profile status transition is valid.
 */
export function isValidProfileTransition(from: ProfileStatus, to: ProfileStatus): boolean {
  return PROFILE_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Assert that a profile status transition is valid.
 * Throws ContractError if the transition is not allowed.
 */
export function assertValidProfileTransition(from: ProfileStatus | null, to: ProfileStatus): void {
  if (from === null) return;

  if (!isValidProfileTransition(from, to)) {
    throw new ContractError(
      `Invalid profile status transition: ${from} → ${to}. Allowed: [${PROFILE_TRANSITIONS[from]?.join(", ") || "none"}]`,
      "precondition",
    );
  }
}

/**
 * Assert that a status string is a valid ProfileStatus.
 */
export function assertValidProfileStatus(status: string): asserts status is ProfileStatus {
  requires(
    PROFILE_STATUSES.includes(status as ProfileStatus),
    `Invalid profile status: ${status}. Valid statuses: [${PROFILE_STATUSES.join(", ")}]`,
  );
}
```

Note: `canActivate()` is removed — it checked `approved → active` which no longer exists as a separate step.

- [ ] **Step 2: Update profile-status.test.ts**

Replace the entire content of `src/lib/contracts/profile-status.test.ts`:

```typescript
import { describe, expect, it } from "vitest";

import { ContractError } from "./index";
import {
  assertValidProfileStatus,
  assertValidProfileTransition,
  isValidProfileTransition,
  PROFILE_STATUSES,
  PROFILE_TRANSITIONS,
  TERMINAL_PROFILE_STATUSES,
} from "./profile-status";

describe("Profile Status State Machine", () => {
  describe("isValidProfileTransition", () => {
    it("allows registered → pending", () => {
      expect(isValidProfileTransition("registered", "pending")).toBe(true);
    });

    it("allows the full interview flow ending in active", () => {
      expect(isValidProfileTransition("pending", "invite_sent")).toBe(true);
      expect(isValidProfileTransition("invite_sent", "interview_scheduled")).toBe(true);
      expect(isValidProfileTransition("interview_scheduled", "interviewed")).toBe(true);
      expect(isValidProfileTransition("interviewed", "active")).toBe(true);
    });

    it("allows skipping interview: pending → active", () => {
      expect(isValidProfileTransition("pending", "active")).toBe(true);
    });

    it("allows waitlisting from interview statuses", () => {
      expect(isValidProfileTransition("pending", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("invite_sent", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("interview_scheduled", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("interviewed", "waitlisted")).toBe(true);
    });

    it("allows coming off waitlist: waitlisted → active", () => {
      expect(isValidProfileTransition("waitlisted", "active")).toBe(true);
    });

    it("allows active ↔ inactive cycle", () => {
      expect(isValidProfileTransition("active", "inactive")).toBe(true);
      expect(isValidProfileTransition("inactive", "active")).toBe(true);
    });

    it("rejects transitions from terminal status (rejected)", () => {
      for (const status of PROFILE_STATUSES) {
        expect(isValidProfileTransition("rejected", status)).toBe(false);
      }
    });

    it("rejects active → approved (approved no longer exists in profile)", () => {
      expect(isValidProfileTransition("active", "approved" as any)).toBe(false);
    });

    it("rejects backwards transitions", () => {
      expect(isValidProfileTransition("active", "pending")).toBe(false);
      expect(isValidProfileTransition("interviewed", "registered")).toBe(false);
    });

    it("allows admin actions from registered", () => {
      expect(isValidProfileTransition("registered", "invite_sent")).toBe(true);
      expect(isValidProfileTransition("registered", "active")).toBe(true);
      expect(isValidProfileTransition("registered", "waitlisted")).toBe(true);
      expect(isValidProfileTransition("registered", "rejected")).toBe(true);
    });
  });

  describe("assertValidProfileTransition", () => {
    it("does not throw for valid transitions", () => {
      expect(() => assertValidProfileTransition("registered", "pending")).not.toThrow();
      expect(() => assertValidProfileTransition("interviewed", "active")).not.toThrow();
    });

    it("allows any transition from null (new record)", () => {
      expect(() => assertValidProfileTransition(null, "registered")).not.toThrow();
      expect(() => assertValidProfileTransition(null, "active")).not.toThrow();
    });

    it("throws ContractError for invalid transitions", () => {
      expect(() => assertValidProfileTransition("active", "pending")).toThrow(ContractError);
      expect(() => assertValidProfileTransition("rejected", "pending")).toThrow(ContractError);
    });

    it("includes helpful error message", () => {
      try {
        assertValidProfileTransition("rejected", "pending");
      } catch (e) {
        expect(e).toBeInstanceOf(ContractError);
        expect((e as ContractError).message).toContain("rejected → pending");
        expect((e as ContractError).message).toContain("Allowed: [none]");
      }
    });
  });

  describe("assertValidProfileStatus", () => {
    it("accepts all valid statuses", () => {
      for (const status of PROFILE_STATUSES) {
        expect(() => assertValidProfileStatus(status)).not.toThrow();
      }
    });

    it("rejects approved (no longer a valid profile status)", () => {
      expect(() => assertValidProfileStatus("approved")).toThrow(ContractError);
    });

    it("throws for invalid status strings", () => {
      expect(() => assertValidProfileStatus("invalid")).toThrow(ContractError);
      expect(() => assertValidProfileStatus("ACTIVE")).toThrow(ContractError);
      expect(() => assertValidProfileStatus("")).toThrow(ContractError);
    });
  });

  describe("TERMINAL_PROFILE_STATUSES", () => {
    it("contains only rejected", () => {
      expect(TERMINAL_PROFILE_STATUSES).toEqual(["rejected"]);
    });

    it("terminal statuses have no outgoing transitions", () => {
      for (const status of TERMINAL_PROFILE_STATUSES) {
        expect(PROFILE_TRANSITIONS[status]).toEqual([]);
      }
    });
  });

  describe("transition completeness", () => {
    it("every status has an entry in PROFILE_TRANSITIONS", () => {
      for (const status of PROFILE_STATUSES) {
        expect(PROFILE_TRANSITIONS[status]).toBeDefined();
      }
    });

    it("all transition targets are valid statuses", () => {
      for (const status of PROFILE_STATUSES) {
        for (const target of PROFILE_TRANSITIONS[status]) {
          expect(PROFILE_STATUSES).toContain(target);
        }
      }
    });

    it("approved is not a valid profile status", () => {
      expect(PROFILE_STATUSES).not.toContain("approved");
    });
  });
});
```

- [ ] **Step 3: Update application-profile-sync.ts**

In `src/lib/contracts/application-profile-sync.ts`, update the `VALID_STATUS_PAIRS` array. Remove `["approved", "approved"]`:

```typescript
export const VALID_STATUS_PAIRS: readonly [ApplicationStatus, ProfileStatus][] = [
  ["draft", "registered"],
  ["pending", "pending"],
  ["invite_sent", "invite_sent"],
  ["interview_scheduled", "interview_scheduled"],
  ["interviewed", "interviewed"],
  ["approved", "active"],
  ["waitlisted", "waitlisted"],
  ["rejected", "rejected"],
] as const;
```

- [ ] **Step 4: Update application-profile-sync.test.ts**

In `src/lib/contracts/application-profile-sync.test.ts`, update the test for valid pairs:

Change the length check from 9 to 8:
```typescript
expect(VALID_STATUS_PAIRS).toHaveLength(8);
```

Remove the line:
```typescript
expect(VALID_STATUS_PAIRS).toContainEqual(["approved", "approved"]);
```

- [ ] **Step 5: Run tests**

Run: `pnpm test -- src/lib/contracts/`
Expected: All contract tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/lib/contracts/
git commit -m "feat: remove approved from profile state machine, update sync pairs"
```

---

### Task 3: Server Actions — Write `active` instead of `approved`

**Files:**
- Modify: `src/app/(portal)/admin/applications/actions.ts`
- Modify: `src/app/(portal)/admin/payments/actions.ts`
- Modify: `src/lib/webhooks/givebutter.ts`

- [ ] **Step 1: Update approveApplication()**

In `src/app/(portal)/admin/applications/actions.ts`, find line 365:

```typescript
await tx.update(profiles).set({ status: "approved", role: "member" }).where(eq(profiles.id, application.userId));
```

Change to:

```typescript
await tx.update(profiles).set({ status: "active", role: "member" }).where(eq(profiles.id, application.userId));
```

Also find the `assertApplicationProfileSync("approved", "approved")` call on line 374 and change to:

```typescript
assertApplicationProfileSync("approved", "active");
```

- [ ] **Step 2: Update payments/actions.ts**

In `src/app/(portal)/admin/payments/actions.ts`, find line 71:

```typescript
if (profile?.status === "approved" && paymentStatus === "paid") {
```

Change to:

```typescript
if (profile?.status === "active" && paymentStatus === "paid") {
```

Find line 226 where it sets `status: "approved"`:

```typescript
await tx.update(profiles).set({ status: "approved" }).where(eq(profiles.id, userId));
```

Change to:

```typescript
await tx.update(profiles).set({ status: "active" }).where(eq(profiles.id, userId));
```

- [ ] **Step 3: Update givebutter.ts**

In `src/lib/webhooks/givebutter.ts`, find line 767:

```typescript
await tx.update(profiles).set({ status: "approved" }).where(eq(profiles.id, userId));
```

Change to:

```typescript
await tx.update(profiles).set({ status: "active" }).where(eq(profiles.id, userId));
```

- [ ] **Step 4: Search for any remaining `approved` writes**

Run: `grep -rn "status.*approved" --include='*.ts' src/ | grep -v node_modules | grep -v '.test.' | grep -v 'application-status' | grep -v 'contracts' | grep -v 'drizzle/schema'`

Verify no remaining code writes `approved` to profiles. Application status files should still reference `approved` (that's the application's terminal state, not the profile's).

- [ ] **Step 5: Commit**

```bash
git add src/app/(portal)/admin/applications/actions.ts src/app/(portal)/admin/payments/actions.ts src/lib/webhooks/givebutter.ts
git commit -m "feat: write active instead of approved for profile status in all server actions"
```

---

### Task 4: Display Mapping — Status labels and colors

**Files:**
- Modify: `src/app/(portal)/admin/members/member-badges.ts`

- [ ] **Step 1: Add status labels and getStatusLabel function**

Replace the entire content of `src/app/(portal)/admin/members/member-badges.ts`:

```typescript
import type { MemberRow } from "./use-members-query";

export const roleColors: Record<string, string> = {
  admin: "badge-error",
  member: "badge-primary",
  applicant: "badge-secondary",
};

export const statusColors: Record<string, string> = {
  active: "badge-success",
  inactive: "badge-ghost",
  registered: "badge-ghost",
  pending: "badge-warning",
  invite_sent: "badge-info",
  interview_scheduled: "badge-secondary",
  interviewed: "badge-accent",
  waitlisted: "badge-warning",
  rejected: "badge-error",
};

export const statusLabels: Record<string, string> = {
  active: "Member",
  inactive: "Inactive",
  registered: "Application Started",
  pending: "Awaiting Review",
  invite_sent: "Interview Invited",
  interview_scheduled: "Interview Booked",
  interviewed: "Decision Pending",
  waitlisted: "Waitlisted",
  rejected: "Declined",
};

/** Get human-readable label for a profile status. Falls back to raw value. */
export function getStatusLabel(status: string): string {
  return statusLabels[status] ?? status;
}

/** Map a MemberRow to the shape MemberActions expects */
export function toActionProps(member: MemberRow) {
  return {
    id: member.id,
    name: member.name,
    email: member.email,
    phone: member.phone,
    role: member.role,
    status: member.status,
    admin_roles: member.adminRoles,
    invited_at: member.invitedAt,
  };
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/(portal)/admin/members/member-badges.ts
git commit -m "feat: add statusLabels map and getStatusLabel function"
```

---

### Task 5: Badge Rendering — Use labels across the portal

**Files:**
- Modify: `src/app/(portal)/admin/members/member-card.tsx`
- Modify: `src/app/(portal)/admin/members/members-table.tsx`
- Modify: `src/app/(portal)/admin/members/[id]/page.tsx`
- Modify: `src/app/(portal)/admin/members/member-actions.tsx`
- Modify: `src/app/(portal)/admin/members/page.tsx`
- Modify: `src/app/(portal)/admin/dues/dues-tabs.tsx`
- Modify: `src/app/(portal)/admin/reports/engagement/engagement-tabs.tsx`
- Modify: `src/app/(portal)/admin/applications/[id]/page.tsx`

- [ ] **Step 1: Update member-card.tsx**

In `src/app/(portal)/admin/members/member-card.tsx`, update import:

```typescript
import { getStatusLabel, roleColors, statusColors, toActionProps } from "./member-badges";
```

Change the status badge (line 37) from:

```tsx
<span className={`badge badge-sm ${statusColors[status] || "badge-ghost"}`}>{status}</span>
```

to:

```tsx
<span className={`badge badge-sm ${statusColors[status] || "badge-ghost"}`}>{getStatusLabel(status)}</span>
```

- [ ] **Step 2: Update members-table.tsx**

In `src/app/(portal)/admin/members/members-table.tsx`, update import:

```typescript
import { getStatusLabel, roleColors, statusColors, toActionProps } from "./member-badges";
```

Find the status column cell renderer (around line 58-59) and change `{status}` to `{getStatusLabel(status)}`:

```tsx
return <span className={`badge ${statusColors[status] || "badge-ghost"}`}>{getStatusLabel(status)}</span>;
```

- [ ] **Step 3: Update member detail page [id]/page.tsx**

In `src/app/(portal)/admin/members/[id]/page.tsx`, add import:

```typescript
import { getStatusLabel } from "../member-badges";
```

Remove the local `statusColors` definition (it's already in member-badges). Import it:

```typescript
import { getStatusLabel, statusColors } from "../member-badges";
```

Change the status badge from:

```tsx
<span className={`badge ${statusColors[status] || "badge-ghost"}`}>{status}</span>
```

to:

```tsx
<span className={`badge ${statusColors[status] || "badge-ghost"}`}>{getStatusLabel(status)}</span>
```

- [ ] **Step 4: Update member-actions.tsx status dropdown**

In `src/app/(portal)/admin/members/member-actions.tsx`, add import:

```typescript
import { getStatusLabel } from "./member-badges";
```

Find the status select dropdown options (around line 247-253). Change the option text from:

```tsx
{status.charAt(0).toUpperCase() + status.slice(1)}
```

to:

```tsx
{getStatusLabel(status)}
```

- [ ] **Step 5: Update members page.tsx STATUSES array**

In `src/app/(portal)/admin/members/page.tsx`, remove `"approved"` from STATUSES:

```typescript
const STATUSES = ["active", "inactive"] as const;
```

- [ ] **Step 6: Update dues-tabs.tsx**

In `src/app/(portal)/admin/dues/dues-tabs.tsx`, add import at top:

```typescript
import { getStatusLabel } from "@/app/(portal)/admin/members/member-badges";
```

Find all `{m.member_status}` badge renderings and change to `{getStatusLabel(m.member_status)}`.

- [ ] **Step 7: Update engagement-tabs.tsx**

In `src/app/(portal)/admin/reports/engagement/engagement-tabs.tsx`, add import:

```typescript
import { getStatusLabel } from "@/app/(portal)/admin/members/member-badges";
```

Change `{m.member_status}` badge to `{getStatusLabel(m.member_status)}`.

- [ ] **Step 8: Update application detail page [id]/page.tsx**

In `src/app/(portal)/admin/applications/[id]/page.tsx`, the `statusColors` map uses application-specific labels (pending, invite_sent, etc.). These already have different visual treatment. Add a separate `applicationStatusLabels` map inline or import `getStatusLabel` and use it for the status badge text.

Change the status badge in the header from:

```tsx
{(application.status ?? "pending").replace("_", " ")}
```

to use the status labels. Since application statuses overlap with profile statuses, `getStatusLabel` works here too:

```tsx
import { getStatusLabel } from "@/app/(portal)/admin/members/member-badges";
```

```tsx
{getStatusLabel(application.status ?? "pending")}
```

- [ ] **Step 9: Lint and build**

Run: `npx biome check --write --unsafe src/app/(portal)/admin/members/ src/app/(portal)/admin/dues/ src/app/(portal)/admin/reports/engagement/ src/app/(portal)/admin/applications/`
Run: `pnpm run build`
Expected: No errors.

- [ ] **Step 10: Commit**

```bash
git add src/app/(portal)/admin/members/ src/app/(portal)/admin/dues/dues-tabs.tsx src/app/(portal)/admin/reports/engagement/engagement-tabs.tsx src/app/(portal)/admin/applications/\[id\]/page.tsx
git commit -m "feat: use human-readable status labels across all admin badge rendering"
```

---

### Task 6: Sidebar Nav — Add engagement funnel link

**Files:**
- Modify: `src/components/admin-nav.tsx`

- [ ] **Step 1: Add engagement link under Reports**

In `src/components/admin-nav.tsx`, find the Reports section (around line 134-141). Add the engagement link. Also add the Reports hub and Readiness pages:

```typescript
{
  title: "Reports",
  items: [
    { href: "/admin/reports", label: "Reports", icon: BarChart3 },
    { href: "/admin/reports/engagement", label: "Engagement", icon: Users },
    { href: "/admin/reports/readiness", label: "Readiness", icon: ClipboardCheck },
    { href: "/admin/headcounts", label: "Headcounts", icon: BarChart3 },
    { href: "/admin/headcounts/tshirts", label: "T-Shirts", icon: Shirt },
    { href: "/admin/headcounts/arrivals", label: "Arrivals", icon: CalendarDays },
    { href: "/admin/headcounts/dietary", label: "Dietary", icon: UtensilsCrossed },
  ],
},
```

Make sure `Users` and `ClipboardCheck` are in the lucide-react import at the top of the file.

- [ ] **Step 2: Lint and verify**

Run: `npx biome check --write --unsafe src/components/admin-nav.tsx && pnpm run build`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/components/admin-nav.tsx
git commit -m "feat: add engagement funnel and readiness links to sidebar nav"
```

---

### Task 7: Final Verification and PR

- [ ] **Step 1: Run full test suite**

Run: `pnpm test`
Expected: All tests pass. Contract tests updated, no regressions.

- [ ] **Step 2: Run full build**

Run: `pnpm run build`
Expected: Build succeeds.

- [ ] **Step 3: Run lint**

Run: `npx biome check src/`
Expected: No errors (warnings OK).

- [ ] **Step 4: Push and create PR**

```bash
git push -u origin feat/status-label-consolidation
gh pr create --title "feat: consolidate approved/active status and add human-readable badges" --body "..."
```

PR body should reference:
- Spec: `docs/superpowers/specs/2026-03-26-status-label-consolidation-design.md`
- DB migration: `approved` → `active` (8 rows), constraint tightened, view updated
- Contracts: `approved` removed from profile state machine, sync pairs updated
- Server actions: 3 files updated to write `active` instead of `approved`
- Display: `statusLabels` map with 9 human-readable labels, used across 8+ badge sites
- Sidebar: engagement funnel + readiness added under Reports
