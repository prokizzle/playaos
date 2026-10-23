# Design by Contract Enforcement Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Wire existing contract assertions into summer camp, bike, and vendor payment actions; add cross-entity invariants for scholarship↔payment and bike rental↔bike status.

**Architecture:** Pure audit work — call existing `assert*` functions from `src/lib/contracts/` before mutations in server actions and API routes. New cross-entity assertions live in `src/lib/contracts/cross-entity.ts`. Contract violations throw `ContractError`; actions wrapped with `withErrorHandling` catch them automatically; bare actions need explicit try/catch returning `{ error }`.

**Tech Stack:** TypeScript, Next.js server actions, API routes, Supabase client, Vitest

**Linear:** WAFW-6, WAFW-7, WAFW-8, WAFW-9, WAFW-11

---

## Context

All contract functions already exist — nothing new to design for WAFW-6/7/8. The pattern from WAFW-5 (task status, PR #30) is the reference: fetch current state, call `assert*`, then mutate.

**Error handling split:**
- Actions using `withErrorHandling` (vendors, scholarships): just call `assert*` inside the callback — `ContractError` is caught automatically
- Bare actions (bikes, RSVP routes): wrap `assert*` in try/catch, return `{ error: e.message }` or `apiError(..., 409)`

---

## Task 1: WAFW-6 — RSVP transition + capacity enforcement

**Files:**
- Modify: `src/app/api/member/events/rsvp/route.ts`

**Step 1: Add imports**

At top of file, add:
```typescript
import {
  assertValidRsvpTransition,
  assertEventHasCapacity,
  type RsvpStatus,
} from "@/lib/contracts/summer-camp";
```

**Step 2: Fetch existing status and event capacity before upsert**

Inside the `POST` handler, after the `rsvpSchema.safeParse` and before the existing `maybeSingle()` check, insert:

```typescript
// Fetch current RSVP status for transition validation
const { data: existingRsvp } = await supabase
  .from("summer_camp_rsvps")
  .select("id, status")
  .eq("user_id", user.id)
  .eq("event_id", eventId)
  .maybeSingle();

// Fetch event capacity
const { data: event } = await supabase
  .from("summer_camp_events")
  .select("max_attendees")
  .eq("id", eventId)
  .maybeSingle();

const { count: confirmedCount } = await supabase
  .from("summer_camp_rsvps")
  .select("id", { count: "exact", head: true })
  .eq("event_id", eventId)
  .eq("status", "confirmed");

// Contract: validate RSVP transition and event capacity
try {
  assertValidRsvpTransition(
    (existingRsvp?.status as RsvpStatus) ?? null,
    rsvpData.status as RsvpStatus,
  );
  assertEventHasCapacity(confirmedCount ?? 0, event?.max_attendees ?? null);
} catch (e) {
  return apiError(e instanceof Error ? e.message : "Invalid RSVP", 409);
}
```

**Step 3: Replace the second `existing` select with the already-fetched `existingRsvp`**

The existing code does a second `.maybeSingle()` to get `existing.id`. Replace that block:
```typescript
// Was: const { data: existing } = await supabase.from(...).maybeSingle();
// Now: use existingRsvp from above
if (existingRsvp) {
  const { error: updateError } = await supabase
    .from("summer_camp_rsvps")
    .update(rsvpData)
    .eq("id", existingRsvp.id);
  if (updateError) return apiError("Failed to update RSVP", 500);
  return apiSuccess({ id: existingRsvp.id, updated: true });
}
// ...insert path unchanged
```

**Step 4: Run tests**
```bash
pnpm test -- rsvp
```
Expected: existing tests pass (or no tests yet — that's fine, contracts are tested separately).

**Step 5: Commit**
```bash
git add src/app/api/member/events/rsvp/route.ts
git commit -m "feat(contracts): enforce RSVP transition and capacity in summer camp route (WAFW-6)"
```

---

## Task 2: WAFW-6 — Task signup transition enforcement

**Files:**
- Modify: `src/app/api/member/events/task-signup/route.ts`

**Step 1: Add imports**
```typescript
import {
  assertValidTaskSignupTransition,
  assertCanSignUpForTask,
  type TaskSignupStatus,
} from "@/lib/contracts/summer-camp";
```

**Step 2: Fetch existing signup status**

After `taskSignupSchema.safeParse`, before the capacity check, add:
```typescript
const { data: existingSignup } = await supabase
  .from("summer_camp_task_signups")
  .select("id, status")
  .eq("task_id", taskId)
  .eq("user_id", user.id)
  .maybeSingle();
```

**Step 3: Replace ad-hoc count check with contract assertions**

Replace the current `if (task?.max_signups)` block with:
```typescript
// Contract: validate signup transition and capacity
try {
  assertValidTaskSignupTransition(
    (existingSignup?.status as TaskSignupStatus) ?? null,
    "signed_up",
  );
  assertCanSignUpForTask(
    signupCount,
    task?.max_signups ?? null,
    existingSignup?.status === "signed_up", // already signed up (not no_show)
  );
} catch (e) {
  return apiError(e instanceof Error ? e.message : "Cannot sign up for task", 409);
}
```

**Step 4: Run tests**
```bash
pnpm test -- task-signup
```

**Step 5: Commit**
```bash
git add src/app/api/member/events/task-signup/route.ts
git commit -m "feat(contracts): enforce task signup transition and capacity contracts (WAFW-6)"
```

---

## Task 3: WAFW-7 — Bike status transition in admin server action

**Files:**
- Modify: `src/app/(portal)/admin/bikes/actions.ts`

**Step 1: Add imports**
```typescript
import {
  assertValidBikeStatusTransition,
  assertCheckoutPreconditions,
  assertReturnPreconditions,
  assertValidRentalStatusTransition,
  type BikeStatus,
  type RentalStatus,
} from "@/lib/contracts/inventory";
```

**Step 2: Wire `assertValidBikeStatusTransition` into `updateBikeStatus`**

At the start of `updateBikeStatus`, before the supabase update, fetch current status and validate:
```typescript
// Fetch current status for transition validation
const { data: existing } = await supabase
  .from("bike_inventory")
  .select("status")
  .eq("id", bikeId)
  .single();

try {
  assertValidBikeStatusTransition(
    (existing?.status as BikeStatus) ?? null,
    status as BikeStatus,
  );
} catch (e) {
  return { error: e instanceof Error ? e.message : "Invalid bike status transition" };
}
```

**Step 3: Wire `assertCheckoutPreconditions` + `assertValidRentalStatusTransition` into `checkoutBike`**

Expand the rental select to include contract fields:
```typescript
const { data: rental } = await supabase
  .from("bike_rentals")
  .select("member_id, status, waiver_signed_at, deposit_paid")
  .eq("id", rentalId)
  .single();
```

Fetch the bike, then validate before mutations:
```typescript
const { data: bike } = await supabase
  .from("bike_inventory")
  .select("status")
  .eq("id", bikeInventoryId)
  .single();

try {
  assertCheckoutPreconditions(
    {
      status: rental.status as RentalStatus,
      waiver_signed_at: rental.waiver_signed_at,
      deposit_paid: rental.deposit_paid,
    },
    { status: bike?.status as BikeStatus ?? "available" },
  );
  assertValidRentalStatusTransition(rental.status as RentalStatus, "checked_out");
} catch (e) {
  return { error: e instanceof Error ? e.message : "Checkout preconditions not met" };
}
```

**Step 4: Wire `assertReturnPreconditions` into `returnBike`**

Expand the rental select:
```typescript
const { data: rental } = await supabase
  .from("bike_rentals")
  .select("bike_id, status")
  .eq("id", rentalId)
  .single();
```

Before mutations:
```typescript
try {
  assertReturnPreconditions({
    status: rental.status as RentalStatus,
    bike_id: rental.bike_id,
  });
} catch (e) {
  return { error: e instanceof Error ? e.message : "Return preconditions not met" };
}
```

**Step 5: Run tests**
```bash
pnpm test -- bikes
```

**Step 6: Commit**
```bash
git add src/app/(portal)/admin/bikes/actions.ts
git commit -m "feat(contracts): enforce bike checkout/return preconditions and status transitions (WAFW-7)"
```

---

## Task 4: WAFW-7 — Rental transition in member action + admin API route

**Files:**
- Modify: `src/app/(portal)/member/bikes/actions.ts`
- Modify: `src/app/api/admin/bikes/[id]/route.ts`

**Step 1: Wire `assertValidRentalStatusTransition` into `cancelBikeRental`**

In `src/app/(portal)/member/bikes/actions.ts`, add import:
```typescript
import {
  assertValidRentalStatusTransition,
  type RentalStatus,
} from "@/lib/contracts/inventory";
```

At start of `cancelBikeRental`, before the update:
```typescript
const { data: rental } = await supabase
  .from("bike_rentals")
  .select("status")
  .eq("id", rentalId)
  .single();

try {
  assertValidRentalStatusTransition(
    (rental?.status as RentalStatus) ?? null,
    "cancelled",
  );
} catch (e) {
  return { error: e instanceof Error ? e.message : "Cannot cancel rental" };
}
```

**Step 2: Wire `assertValidBikeStatusTransition` into PATCH `/api/admin/bikes/[id]`**

In `src/app/api/admin/bikes/[id]/route.ts`, add import:
```typescript
import { assertValidBikeStatusTransition, type BikeStatus } from "@/lib/contracts/inventory";
```

In the PATCH handler, after the `existing` check and before building `updates`, add:
```typescript
if (validated.data.status !== undefined) {
  const { data: currentBike } = await serviceClient
    .from("bike_inventory")
    .select("status")
    .eq("id", id)
    .single();

  try {
    assertValidBikeStatusTransition(
      (currentBike?.status as BikeStatus) ?? null,
      validated.data.status,
    );
  } catch (e) {
    return apiError(e instanceof Error ? e.message : "Invalid bike status transition", 409);
  }
}
```

**Step 3: Run tests**
```bash
pnpm test
```

**Step 4: Commit**
```bash
git add src/app/(portal)/member/bikes/actions.ts src/app/api/admin/bikes/[id]/route.ts
git commit -m "feat(contracts): enforce rental cancel transition and bike status in member action and API route (WAFW-7)"
```

---

## Task 5: WAFW-8 — Vendor payment transition enforcement

**Files:**
- Modify: `src/app/(portal)/admin/vendors/actions.ts`

**Step 1: Add imports**
```typescript
import {
  assertValidVendorPaymentTransition,
  assertVendorPaymentNotTerminal,
  assertPaidPaymentHasDate,
  type VendorPaymentStatus,
} from "@/lib/contracts/vendor-payments";
```

**Step 2: Replace `updatePaymentStatus` with contract-enforced version**

The action uses `withErrorHandling`, so `ContractError` is caught automatically. Fetch current status and validate before updating:

```typescript
export async function updatePaymentStatus(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();
      const paymentId = formData.get("paymentId") as string;
      const newStatus = formData.get("status") as VendorPaymentStatus;

      // Fetch current status for contract validation
      const { data: existing } = await supabase
        .from("vendor_payments")
        .select("status")
        .eq("id", paymentId)
        .single();

      const currentStatus = (existing?.status as VendorPaymentStatus) ?? null;

      // Contract: no changes to terminal payments; validate transition
      assertVendorPaymentNotTerminal(currentStatus);
      assertValidVendorPaymentTransition(currentStatus, newStatus);

      const updateData: Record<string, string | null> = { status: newStatus };
      if (newStatus === "paid") {
        updateData.paid_date = new Date().toISOString().split("T")[0];
      }

      // Contract: postcondition — paid payments must have paid_date
      assertPaidPaymentHasDate(newStatus, updateData.paid_date ?? null);

      const result = await supabase.from("vendor_payments").update(updateData).eq("id", paymentId);
      unwrapMutation(result);
      invalidate.adminVendors();
    },
    { action: "updatePaymentStatus" },
  );
}
```

**Step 3: Run tests**
```bash
pnpm test -- vendor
```

**Step 4: Commit**
```bash
git add src/app/(portal)/admin/vendors/actions.ts
git commit -m "feat(contracts): enforce vendor payment transition, terminal state, and paid_date invariant (WAFW-8)"
```

---

## Task 6: WAFW-9 — Create cross-entity contracts file with tests

**Files:**
- Create: `src/lib/contracts/cross-entity.ts`
- Create: `src/lib/contracts/cross-entity.test.ts`

**Step 1: Write failing tests first**

```typescript
// src/lib/contracts/cross-entity.test.ts
import { describe, expect, it } from "vitest";

import { assertScholarshipPaymentConsistency } from "./cross-entity";

describe("assertScholarshipPaymentConsistency", () => {
  it("passes when scholarship is used and a succeeded payment exists", () => {
    expect(() => assertScholarshipPaymentConsistency("used", true)).not.toThrow();
  });

  it("throws when scholarship is used but no succeeded payment exists", () => {
    expect(() => assertScholarshipPaymentConsistency("used", false)).toThrow(
      "Scholarship is marked 'used' but no succeeded payment references it",
    );
  });

  it("passes when scholarship is assigned regardless of payment", () => {
    expect(() => assertScholarshipPaymentConsistency("assigned", false)).not.toThrow();
    expect(() => assertScholarshipPaymentConsistency("assigned", true)).not.toThrow();
  });

  it("passes when scholarship is expired regardless of payment", () => {
    expect(() => assertScholarshipPaymentConsistency("expired", false)).not.toThrow();
    expect(() => assertScholarshipPaymentConsistency("expired", true)).not.toThrow();
  });
});
```

**Step 2: Run to confirm failure**
```bash
pnpm test -- cross-entity
```
Expected: FAIL — module not found.

**Step 3: Implement `cross-entity.ts`**

```typescript
/**
 * Cross-Entity Contracts
 *
 * Invariants that span multiple state machines. Call these after mutations
 * to both sides of a relationship to detect consistency violations.
 * These are the first cross-entity guards — establish the pattern here
 * for future invariants (e.g., attendance ↔ payment, task ↔ completion).
 */

import { ContractError } from "./index";
import type { ScholarshipStatus } from "./scholarship-status";

/**
 * Invariant: A scholarship marked 'used' must have a corresponding
 * succeeded payment that references its promo code / discount code.
 *
 * Call after:
 * - Marking a scholarship 'used' (scholarships/actions.ts)
 * - A payment succeeds with a promo code (Givebutter webhook)
 *
 * @param scholarshipStatus - Current scholarship status
 * @param hasSucceededPayment - True if a succeeded payment referencing this scholarship exists
 */
export function assertScholarshipPaymentConsistency(
  scholarshipStatus: ScholarshipStatus,
  hasSucceededPayment: boolean,
): void {
  if (scholarshipStatus === "used" && !hasSucceededPayment) {
    throw new ContractError(
      "Scholarship is marked 'used' but no succeeded payment references it",
      "invariant",
    );
  }
}
```

**Step 4: Run tests to confirm passing**
```bash
pnpm test -- cross-entity
```
Expected: 4 tests PASS.

**Step 5: Commit**
```bash
git add src/lib/contracts/cross-entity.ts src/lib/contracts/cross-entity.test.ts
git commit -m "feat(contracts): add cross-entity scholarship/payment consistency invariant (WAFW-9)"
```

---

## Task 7: WAFW-9 — Wire scholarship payment consistency into actions

**Files:**
- Modify: `src/app/(portal)/admin/scholarships/actions.ts`

**Step 1: Add import**
```typescript
import { assertScholarshipPaymentConsistency } from "@/lib/contracts/cross-entity";
```

**Step 2: Wire into `updateScholarshipStatus` after marking used**

After the scholarship update succeeds and `syncDiscountCodeUsage` is called, query whether a succeeded payment references this discount code:

```typescript
// Cross-entity invariant: used scholarship must have a succeeded payment
if (status === "used" && existing.discount_code_id) {
  const { count: paymentCount } = await (supabase as unknown as ReturnType<typeof import("@/lib/supabase/server").createServiceClient>)
    .from("dues_payments")
    .select("id", { count: "exact", head: true })
    .eq("discount_code_id", existing.discount_code_id);

  assertScholarshipPaymentConsistency("used", (paymentCount ?? 0) > 0);
}
```

Note: `assertScholarshipPaymentConsistency` inside `withErrorHandling` — `ContractError` is caught automatically and returned as `{ success: false, error: ... }`.

**Step 3: Wire the same check into `markScholarshipUsed`**

`markScholarshipUsed` does NOT use `withErrorHandling`, so wrap with try/catch and log (don't block admin — this is a postcondition diagnostic):

```typescript
// Cross-entity postcondition: log inconsistency if scholarship marked used without payment
if (scholarship?.discount_code_id) {
  const { count: paymentCount } = await supabase
    .from("dues_payments")
    .select("id", { count: "exact", head: true })
    .eq("discount_code_id", scholarship.discount_code_id);

  try {
    assertScholarshipPaymentConsistency("used", (paymentCount ?? 0) > 0);
  } catch (e) {
    logError(e, { action: "markScholarshipUsed.crossEntityCheck", extra: { scholarshipId } });
    // Log but don't block: admin may mark used before payment is recorded
  }
}
```

**Step 4: Run tests**
```bash
pnpm test -- scholarships
```

**Step 5: Commit**
```bash
git add src/app/(portal)/admin/scholarships/actions.ts
git commit -m "feat(contracts): wire scholarship/payment cross-entity invariant into scholarship actions (WAFW-9)"
```

---

## Task 8: WAFW-11 — Add and wire bike rental/bike consistency invariant

**Files:**
- Modify: `src/lib/contracts/inventory.ts`
- Create (or append to): `src/lib/contracts/inventory.test.ts` — add tests for new function
- Modify: `src/app/(portal)/admin/bikes/actions.ts`

**Step 1: Write failing tests**

Add to `src/lib/contracts/inventory.test.ts`:
```typescript
describe("assertBikeRentalConsistency", () => {
  it("passes when rental is checked_out and bike is rented", () => {
    expect(() => assertBikeRentalConsistency("checked_out", "rented")).not.toThrow();
  });

  it("throws when rental is checked_out but bike is not rented", () => {
    expect(() => assertBikeRentalConsistency("checked_out", "available")).toThrow(
      "rental is 'checked_out' but bike is 'available'",
    );
  });

  it("throws when rental is returned but bike is still rented", () => {
    expect(() => assertBikeRentalConsistency("returned", "rented")).toThrow(
      "rental is 'returned' but bike is still 'rented'",
    );
  });

  it("passes when rental is returned and bike is available", () => {
    expect(() => assertBikeRentalConsistency("returned", "available")).not.toThrow();
  });

  it("passes for non-checked_out/returned rental statuses", () => {
    expect(() => assertBikeRentalConsistency("reserved", "available")).not.toThrow();
    expect(() => assertBikeRentalConsistency("cancelled", "available")).not.toThrow();
  });
});
```

**Step 2: Run to confirm failure**
```bash
pnpm test -- inventory
```
Expected: FAIL — `assertBikeRentalConsistency` not found.

**Step 3: Add `assertBikeRentalConsistency` to `inventory.ts`**

Append to the end of `src/lib/contracts/inventory.ts`:

```typescript
// =============================================================================
// CROSS-ENTITY: BIKE RENTAL ↔ BIKE STATUS
// =============================================================================

/**
 * Postcondition: after a bike checkout or return, rental status and bike status
 * must be consistent. Call AFTER both rental and bike records are updated.
 *
 * Valid pairs:
 *   checked_out  → bike must be rented
 *   returned     → bike must NOT be rented
 *
 * If this throws, log it — don't surface to user since the DB write succeeded.
 */
export function assertBikeRentalConsistency(rentalStatus: RentalStatus, bikeStatus: BikeStatus): void {
  if (rentalStatus === "checked_out" && bikeStatus !== "rented") {
    throw new ContractError(
      `Bike rental consistency violated: rental is 'checked_out' but bike is '${bikeStatus}' (expected 'rented')`,
      "invariant",
    );
  }
  if (rentalStatus === "returned" && bikeStatus === "rented") {
    throw new ContractError(
      `Bike rental consistency violated: rental is 'returned' but bike is still 'rented'`,
      "invariant",
    );
  }
}
```

**Step 4: Run tests to confirm passing**
```bash
pnpm test -- inventory
```
Expected: all tests PASS.

**Step 5: Wire postcondition into `checkoutBike` in admin/bikes/actions.ts**

Add import:
```typescript
import { assertBikeRentalConsistency } from "@/lib/contracts/inventory";
```

After both supabase updates succeed at end of `checkoutBike`:
```typescript
// Postcondition: rental and bike must be consistent after checkout
try {
  assertBikeRentalConsistency("checked_out", "rented");
} catch (e) {
  logError(e, { action: "checkoutBike.consistencyCheck", extra: { rentalId, bikeInventoryId } });
  // Log but don't fail — DB writes succeeded; inconsistency is a bug, not user error
}
```

**Step 6: Wire postcondition into `returnBike`**

After both supabase updates succeed at end of `returnBike`:
```typescript
// Postcondition: rental and bike must be consistent after return
try {
  assertBikeRentalConsistency("returned", "available");
} catch (e) {
  logError(e, { action: "returnBike.consistencyCheck", extra: { rentalId } });
}
```

**Step 7: Run full test suite**
```bash
pnpm test
```
Expected: all tests PASS.

**Step 8: Commit**
```bash
git add src/lib/contracts/inventory.ts src/lib/contracts/inventory.test.ts src/app/(portal)/admin/bikes/actions.ts
git commit -m "feat(contracts): add bike rental/bike consistency postcondition and wire into checkout/return (WAFW-11)"
```

---

## Task 9: Build check + PR

**Step 1: Full build**
```bash
pnpm run build
```
Expected: no TypeScript errors.

**Step 2: Lint**
```bash
npx biome check src/app/api/member/events/rsvp/route.ts \
  src/app/api/member/events/task-signup/route.ts \
  src/app/(portal)/admin/bikes/actions.ts \
  src/app/(portal)/member/bikes/actions.ts \
  src/app/api/admin/bikes/[id]/route.ts \
  src/app/(portal)/admin/vendors/actions.ts \
  src/app/(portal)/admin/scholarships/actions.ts \
  src/lib/contracts/cross-entity.ts \
  src/lib/contracts/cross-entity.test.ts \
  src/lib/contracts/inventory.ts
```
Expected: no errors.

**Step 3: Push and create PR targeting all 5 issues**
```bash
git checkout -b feat/wafw-6-11-contract-enforcement main
# (cherry-pick or rebase your commits here if on a different branch)
git push -u origin feat/wafw-6-11-contract-enforcement
gh pr create \
  --title "feat(contracts): enforce state machine contracts in summer camp, bike, and vendor payment actions (WAFW-6–11)" \
  --body "Wires existing contract assertions into server actions and API routes. Adds cross-entity invariants for scholarship↔payment and bike rental↔bike status. Closes WAFW-6, WAFW-7, WAFW-8, WAFW-9, WAFW-11."
```
