# Plan Limit Enforcement — Design

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Enforce plan limits (members, admins, orgs, broadcasts, custom domains) so free-tier orgs hit real gates, with clear messaging and a path to upgrade.

**Architecture:** A single `checkPlanLimit(orgId, limitName)` helper reads the org's plan from the DB, looks up the limit in `PLANS` config, counts current usage, and throws a typed `PlanLimitError` if exceeded. Existing server actions call this before gated operations. `withErrorHandling` catches the error and returns a structured result. A `<PlanLimitAlert>` component renders inline errors with role-aware messaging.

**Tech Stack:** Drizzle ORM, existing error hierarchy, existing `PLANS` config in `src/config/plans.ts`, React component for client display.

---

## Core Components

### `PlanLimitError` (new error class)

Extends `AppError`. Fields: `limitName`, `currentCount`, `maxAllowed`, `planName`. Lives in `src/lib/errors/`.

### `checkPlanLimit(orgId, limitName, options?)` (new helper)

Location: `src/lib/gates/plan-limits.ts`

1. Queries `organizations` table for `plan` column.
2. Looks up limit from `PLANS[plan]`.
3. Runs a count query specific to `limitName`.
4. Throws `PlanLimitError` if count >= limit.

All limits come from `src/config/plans.ts` — single source of truth. No hardcoded numbers anywhere else.

### `<PlanLimitAlert>` (new component)

Location: `src/components/plan-limit-alert.tsx`

Accepts error details + user role. Renders:
- **Super admin:** "Your {planName} plan allows {maxAllowed} {noun}. [Upgrade your plan↗](/billing)" (link opens new tab)
- **Regular admin:** "Your organization's {planName} plan allows {maxAllowed} {noun}. Ask your organization owner to upgrade."

Maps `limitName` to human-readable noun automatically.

---

## Enforcement Points

### 1. Member Approval

**File:** `src/app/(portal)/admin/applications/actions.ts` → `approveApplication()`

**Count query:** Active profiles (`status = 'active'`) in the org.

**Limit:** `PLANS[plan].maxMembers`

**Note:** Supplements existing `CAMP_CAPACITY` env var check. Plan limit is checked first.

### 2. Admin Role Assignment

**File:** `src/app/(portal)/admin/members/actions.ts` → `updateProfileRole()`

**Count query:** Profiles with `role IN ('admin', 'super_admin')` in the org.

**Limit:** `PLANS[plan].maxAdmins`

**When:** Only when new role is `admin` or `super_admin` (not on demotion).

### 3. Org Creation

**File:** `src/app/(platform)/orgs/new/actions.ts` → `createOrg()`

**Count query:** Organizations where `ownerClerkUserId` matches current user.

**Limit:** `PLANS[plan].maxCamps` — checked against the user's most restrictive existing org plan.

**Note:** Pre-org check — uses the user's existing orgs to determine limit.

### 4. Broadcast Sends

**File:** `src/app/(portal)/admin/notifications/actions.ts` → `sendPushNotification()`

**Count query:** `notificationLog` entries for this org in the current calendar month.

**Limit:** `PLANS[plan].maxBroadcasts`

### 5. Custom Domain

**File:** `src/app/(platform)/orgs/[orgId]/settings/actions.ts` → `saveCustomDomain()`

**Check:** `PLANS[plan].customDomain === true` (boolean gate, no count).

---

## Error Flow

1. Server action calls `checkPlanLimit(orgId, "members")`
2. Limit exceeded → throws `PlanLimitError`
3. `withErrorHandling` catches it → returns `{ success: false, error: "plan_limit", details: { limitName, currentCount, maxAllowed, planName } }`
4. Client component checks for `plan_limit` error → renders `<PlanLimitAlert>`

---

## Testing

- **`checkPlanLimit` unit tests:** Under limit passes, at/over limit throws with correct fields, missing plan defaults to free, boolean gates work.
- **Per-action tests:** One new "rejects when plan limit reached" case per enforcement point, mocking `checkPlanLimit`.
- **`<PlanLimitAlert>` tests:** Upgrade link for super_admin, "ask owner" for admin, correct nouns and numbers.
